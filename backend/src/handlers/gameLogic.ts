import { APIGatewayProxyHandler } from 'aws-lambda';
import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { ApiGatewayManagementApiClient, PostToConnectionCommand } from '@aws-sdk/client-apigatewaymanagementapi';
import {
  DEFAULT_MODE, GAME_MODES, GameError, MIN_PLAYERS, REACTIONS, clearGame, getPublicRoom, messageFor,
  playDuel, playHeist, playTrap, removePlayer, returnPlayer, settleAway, settleClock, settleDuelSetup, settleEliminationRound, startMode,
} from '../lib/room';
import { CONNECTIONS_TABLE, docClient, loadRoom, retryOnConflict, saveRoom } from '../lib/store';

/** A whole number from 1 to 100, or a GameError the player can read. */
const readNumber = (text: any) => {
  if (!/^-?\d+$/.test(text)) throw new GameError('Invalid guess! Must be a number.');
  const num = parseInt(text, 10);
  if (num < 1 || num > 100) throw new GameError('Invalid guess! Must be between 1 and 100.');
  return num;
};

export const handler: APIGatewayProxyHandler = async (event) => {
  const connectionId = event.requestContext.connectionId;
  const endpoint = `https://${event.requestContext.domainName}/${event.requestContext.stage}`;
  const apiGateway = new ApiGatewayManagementApiClient({ endpoint });

  if (!event.body) return { statusCode: 400, body: 'Missing body' };

  // Security: Prevent DDoS and memory bloat from massive payloads
  if (event.body.length > 2000) {
    return { statusCode: 413, body: 'Payload too large' };
  }

  let payload;
  try {
    payload = JSON.parse(event.body);
  } catch (e) {
    return { statusCode: 400, body: 'Invalid JSON' };
  }

  const { action, roomId, playerName, guess, gameMode, sessionId, targetPlayerName, reaction } = payload;

  // Security: Enforce string type checks on all parameters if they are provided
  if (
    (action && typeof action !== 'string') ||
    (roomId && typeof roomId !== 'string') ||
    (playerName && typeof playerName !== 'string') ||
    (guess && typeof guess !== 'string') ||
    (gameMode && typeof gameMode !== 'string') ||
    (sessionId && typeof sessionId !== 'string') ||
    (targetPlayerName && typeof targetPlayerName !== 'string') ||
    (reaction && typeof reaction !== 'string')
  ) {
    return { statusCode: 400, body: 'Invalid input type' };
  }

  // Security: Enforce string length limits on inputs
  if (
    (roomId && roomId.length > 50) ||
    (action && action.length > 50) ||
    (guess && guess.length > 50) ||
    (gameMode && gameMode.length > 50) ||
    (sessionId && sessionId.length > 100) ||
    (playerName && playerName.length > 50) ||
    (targetPlayerName && targetPlayerName.length > 50)
  ) {
    return { statusCode: 400, body: 'Input exceeds maximum length' };
  }

  const sendMessage = async (connId: string, data: any) => {
    try {
      await apiGateway.send(new PostToConnectionCommand({
        ConnectionId: connId,
        Data: Buffer.from(JSON.stringify(data))
      }));
    } catch (e: any) {
      if (e.$metadata?.httpStatusCode === 410) {
        // connection is stale
      } else {
        console.error(`Failed to send message to ${connId}`, e);
      }
    }
  };

  /** Sends messages in order to everyone in the room who is connected. */
  const broadcast = async (room: any, messages: any[]) => {
    for (const message of messages) {
      for (const p of room.players) {
        if (!p.isDisconnected) await sendMessage(p.connectionId, messageFor(message, room, p.name));
      }
    }
  };

  // Everything in here may run more than once, so it must save before it sends anything
  const handleAction = async () => {
    if (action === 'createRoom') {
      const newRoomId = Math.random().toString(36).substring(2, 6).toUpperCase();
      const safeName = (playerName || 'Host').substring(0, 15).replace(/[^a-zA-Z0-9 ]/g, "");
      const newRoom: any = {
        roomId: newRoomId,
        hostId: connectionId,
        gameMode: GAME_MODES.includes(gameMode) ? gameMode : DEFAULT_MODE,
        players: [{ connectionId, sessionId, name: safeName, score: 0, isDisconnected: false }],
        status: 'waiting', // waiting, playing, finished
        messages: [],
      };
      await saveRoom(newRoom, true);

      await docClient.send(new UpdateCommand({
        TableName: CONNECTIONS_TABLE,
        Key: { connectionId },
        UpdateExpression: 'set roomId = :r',
        ExpressionAttributeValues: { ':r': newRoomId }
      }));

      await sendMessage(connectionId!, { type: 'roomCreated', room: getPublicRoom(newRoom) });

    } else if (action === 'joinRoom') {
      const room = await loadRoom(roomId);
      if (!room?.players.length) throw new GameError('Room not found'); // empty: everyone chose to leave
      if (room.status !== 'waiting') throw new GameError('Game already started');

      settleAway(room); // frees the names of people who never came back

      const safeName = (playerName || 'Guest').substring(0, 15).replace(/[^a-zA-Z0-9 ]/g, "");

      // Security: Ensure player name is unique in this room (case-insensitive)
      if (room.players.some((p: any) => p.name.toLowerCase() === safeName.toLowerCase())) {
        throw new GameError('Name already taken in this room');
      }

      const newPlayer = { connectionId, sessionId, name: safeName, score: 0, isDisconnected: false };
      room.players.push(newPlayer);
      if (!room.players.some((p: any) => p.connectionId === room.hostId)) room.hostId = connectionId;

      await saveRoom(room);
      await docClient.send(new UpdateCommand({
        TableName: CONNECTIONS_TABLE,
        Key: { connectionId },
        UpdateExpression: 'set roomId = :r',
        ExpressionAttributeValues: { ':r': roomId }
      }));

      for (const p of room.players) {
        if (!p.isDisconnected) {
          await sendMessage(p.connectionId, { type: 'playerJoined', room: getPublicRoom(room) });
        }
      }

    } else if (action === 'reconnect') {
      const room = await loadRoom(roomId);
      if (!room) throw new GameError('Room not found');

      const player = room.players.find((p: any) => p.sessionId === sessionId);
      if (!player) throw new GameError('Player not found in room');

      returnPlayer(room, player, connectionId!);

      await saveRoom(room);
      await docClient.send(new UpdateCommand({
        TableName: CONNECTIONS_TABLE,
        Key: { connectionId },
        UpdateExpression: 'set roomId = :r',
        ExpressionAttributeValues: { ':r': roomId }
      }));

      // Notify the reconnected player of current game state
      await sendMessage(connectionId!, { type: 'gameUpdated', room: getPublicRoom(room, player.name) });

      // Notify everyone else that the player is back online
      for (const p of room.players) {
        if (!p.isDisconnected && p.connectionId !== connectionId) {
          await sendMessage(p.connectionId, { type: 'gameUpdated', room: getPublicRoom(room, p.name) });
        }
      }

    } else if (action === 'startGame') {
      const room = await loadRoom(roomId);
      if (!room || room.hostId !== connectionId) throw new GameError('Unauthorized');
      settleAway(room);

      if (gameMode) {
        if (!GAME_MODES.includes(gameMode)) throw new GameError('Invalid game mode');
        room.gameMode = gameMode; // Store selected mode!
      }
      const needed = MIN_PLAYERS[room.gameMode] ?? 1;
      if (room.players.filter((p: any) => !p.isDisconnected).length < needed) {
        throw new GameError(`This mode needs at least ${needed} players.`);
      }

      room.status = 'playing';
      room.startedAt = Date.now(); // lets a reconnecting client tell this game from the last one
      startMode(room);

      await saveRoom(room);

      for (const p of room.players) {
        await sendMessage(p.connectionId, { type: 'gameStarted', room: getPublicRoom(room) });
      }

    } else if (action === 'setGameMode') {
      if (!GAME_MODES.includes(gameMode)) throw new GameError('Invalid game mode');

      const room = await loadRoom(roomId);
      if (!room || room.hostId !== connectionId || room.status !== 'waiting') throw new GameError('Unauthorized');
      room.gameMode = gameMode;
      await saveRoom(room);

      for (const p of room.players) {
        if (!p.isDisconnected) {
          await sendMessage(p.connectionId, { type: 'gameUpdated', room: getPublicRoom(room) });
        }
      }

    } else if (action === 'reaction') {
      if (!REACTIONS.includes(reaction)) throw new GameError('Unknown reaction');
      const room = await loadRoom(roomId);
      const sender = room?.players.find((p: any) => p.connectionId === connectionId);
      if (!sender) throw new GameError('Player not in room');

      // Cooldown lives on the connection record so reactions never write to the game record
      const now = Date.now();
      try {
        await docClient.send(new UpdateCommand({
          TableName: CONNECTIONS_TABLE,
          Key: { connectionId },
          UpdateExpression: 'set lastReactionAt = :now',
          ConditionExpression: 'attribute_not_exists(lastReactionAt) OR lastReactionAt <= :cutoff',
          ExpressionAttributeValues: { ':now': now, ':cutoff': now - 1000 }
        }));
      } catch (e: any) {
        if (e.name === 'ConditionalCheckFailedException') return { statusCode: 200, body: 'Rate limited' };
        throw e;
      }

      for (const p of room!.players) {
        if (!p.isDisconnected) {
          await sendMessage(p.connectionId, { type: 'reaction', playerName: sender.name, reaction });
        }
      }

    } else if (action === 'returnToLobby') {
      const room = await loadRoom(roomId);
      if (!room || room.hostId !== connectionId) throw new GameError('Unauthorized');

      room.status = 'waiting';
      clearGame(room);
      room.players = room.players.filter((p: any) => !p.gone);

      await saveRoom(room);

      for (const p of room.players) {
        await sendMessage(p.connectionId, { type: 'returnedToLobby', room: getPublicRoom(room) });
      }

    } else if (action === 'kickPlayer') {
      const room = await loadRoom(roomId);
      if (!room) throw new GameError('Room not found');
      if (room.hostId !== connectionId) throw new GameError('Unauthorized');

      const kickedPlayer = room.players.find((p: any) => p.name === targetPlayerName);
      if (!kickedPlayer) throw new GameError('Player not found in room');

      // Remove player from the room list
      room.players = room.players.filter((p: any) => p.name !== targetPlayerName);
      // The duel may have been waiting only for this player's number
      const messages = settleDuelSetup(room) || [];

      // Save room changes
      await saveRoom(room);

      // Clean up kicked player's room mapping in connections table so they aren't part of this room anymore
      if (kickedPlayer.connectionId) {
        try {
          await docClient.send(new UpdateCommand({
            TableName: CONNECTIONS_TABLE,
            Key: { connectionId: kickedPlayer.connectionId },
            UpdateExpression: 'remove roomId'
          }));
        } catch (e) {
          console.error('Failed to remove roomId from connection:', e);
        }

        // Notify the kicked player specifically
        await sendMessage(kickedPlayer.connectionId, { type: 'kicked' });
      }

      // Notify the remaining players
      for (const p of room.players) {
        if (!p.isDisconnected) {
          await sendMessage(p.connectionId, { type: 'playerLeft', room: getPublicRoom(room), leftPlayer: targetPlayerName });
        }
      }
      await broadcast(room, messages);

    } else if (action === 'rematchRequest') {
      const room = await loadRoom(roomId);
      if (!room) throw new GameError('Room not found');

      const host = room.players.find((p: any) => p.connectionId === room.hostId);
      if (host) {
        await sendMessage(host.connectionId, { type: 'rematchRequested', playerName });
      }

    } else if (action === 'setSecret') {
      const room = await loadRoom(roomId);
      const player = room?.players.find((p: any) => p.connectionId === connectionId);
      if (!player) throw new GameError('Player not in room');
      const secret = readNumber(guess);
      if (room.status !== 'playing' || room.phase !== 'setting' || Object.prototype.hasOwnProperty.call(room.secrets, player.name)) {
        throw new GameError('Your number is already locked in!');
      }

      room.secrets[player.name] = secret;
      delete player.missed;
      const messages = settleDuelSetup(room) || [{ type: 'gameUpdated', room: getPublicRoom(room) }];
      await saveRoom(room);
      await broadcast(room, messages);

    } else if (action === 'leaveRoom') {
      const room = await loadRoom(roomId);
      const player = room?.players.find((p: any) => p.connectionId === connectionId);
      if (!player) return { statusCode: 200, body: 'Not in room' };
      const messages = removePlayer(room, player);
      await saveRoom(room);
      await broadcast(room, messages);

    } else if (action === 'checkAway') {
      // Clients ask this while someone is missing or out of time, because nothing on the server runs on a timer
      const room = await loadRoom(roomId);
      if (!room?.players.some((p: any) => p.connectionId === connectionId)) return { statusCode: 200, body: 'Not in room' };
      const messages = [...(settleAway(room) || []), ...(settleClock(room) || [])];
      if (messages.length) {
        await saveRoom(room);
        await broadcast(room, messages);
      }

    } else if (action === 'guess') {
      const room = await loadRoom(roomId);
      if (!room || room.status !== 'playing') throw new GameError('Game not active');

      const player = room.players.find((p: any) => p.connectionId === connectionId);
      if (!player) throw new GameError('Player not in room');

      // Rate limit: Cooldown check (minimum 800ms between guesses)
      const now = Date.now();
      if (player.lastGuessedAt && now - player.lastGuessedAt < 800) {
        throw new GameError('Slow down! You are guessing too fast.');
      }
      player.lastGuessedAt = now;
      delete player.missed;
      const num = readNumber(guess);

      let messages: any[];
      if (room.gameMode === 'trap') messages = playTrap(room, player, num);
      else if (room.gameMode === 'heist') messages = playHeist(room, player, num);
      else if (room.gameMode === 'duel') messages = playDuel(room, player, num, targetPlayerName);
      else if (room.gameMode === 'elimination') {
        if (!room.eliminated) room.eliminated = [];
        if (!room.roundGuesses) room.roundGuesses = {};
        if (room.eliminated.includes(player.name)) throw new GameError('You are eliminated!');
        if (Object.prototype.hasOwnProperty.call(room.roundGuesses, player.name)) throw new GameError('You already guessed this round!');
        room.roundGuesses[player.name] = num;
        // No round messages means we are still waiting: just show who has locked in
        messages = settleEliminationRound(room) || [{ type: 'gameUpdated', room: getPublicRoom(room) }];
      } else throw new GameError('This game mode is no longer available.');

      await saveRoom(room);
      await broadcast(room, messages);
    }

    return { statusCode: 200, body: 'Processed' };
  };

  try {
    return await retryOnConflict(handleAction);
  } catch (error: any) {
    console.error('Logic error:', error);
    const clientMessage = error.name === 'GameError' ? error.message : 'An unexpected server error occurred.';
    await sendMessage(connectionId!, { type: 'error', message: clientMessage });
    return { statusCode: 200, body: 'Error processed' };
  }
};
