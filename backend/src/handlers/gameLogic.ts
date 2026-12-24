import { APIGatewayProxyHandler } from 'aws-lambda';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { ApiGatewayManagementApiClient, PostToConnectionCommand } from '@aws-sdk/client-apigatewaymanagementapi';
import { GAME_MODES, REACTIONS, getPublicRoom, heatFor, nextTurnIndex, randomTarget, settleEliminationRound } from '../lib/room';

const client = new DynamoDBClient({});
const docClient = DynamoDBDocumentClient.from(client);
const GAMES_TABLE = process.env.GAMES_TABLE_NAME!;
const CONNECTIONS_TABLE = process.env.CONNECTIONS_TABLE_NAME!;

if (!process.env.GAMES_TABLE_NAME || !process.env.CONNECTIONS_TABLE_NAME) {
  throw new Error("Missing required environment variables: GAMES_TABLE_NAME or CONNECTIONS_TABLE_NAME");
}

class GameError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GameError';
  }
}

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
  } catch(e) {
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
    } catch(e: any) {
      if (e.$metadata?.httpStatusCode === 410) {
        // connection is stale
      } else {
        console.error(`Failed to send message to ${connId}`, e);
      }
    }
  };

  try {
    if (action === 'createRoom') {
      const newRoomId = Math.random().toString(36).substring(2, 6).toUpperCase();
      const safeName = (playerName || 'Host').substring(0, 15).replace(/[^a-zA-Z0-9 ]/g, "");
      const newRoom = {
        roomId: newRoomId,
        hostId: connectionId,
        gameMode: gameMode || 'race', // 'race', 'proximity', 'elimination'
        players: [{ connectionId, sessionId, name: safeName, score: 0, isDisconnected: false }],
        status: 'waiting', // waiting, playing, finished
        messages: [],
      };
      await docClient.send(new PutCommand({ TableName: GAMES_TABLE, Item: newRoom }));
      
      await docClient.send(new UpdateCommand({
        TableName: CONNECTIONS_TABLE,
        Key: { connectionId },
        UpdateExpression: 'set roomId = :r',
        ExpressionAttributeValues: { ':r': newRoomId }
      }));

      await sendMessage(connectionId!, { type: 'roomCreated', room: getPublicRoom(newRoom) });

    } else if (action === 'joinRoom') {
      const { Item: room } = await docClient.send(new GetCommand({ TableName: GAMES_TABLE, Key: { roomId } }));
      if (!room) throw new GameError('Room not found');
      if (room.status !== 'waiting') throw new GameError('Game already started');

      const safeName = (playerName || 'Guest').substring(0, 15).replace(/[^a-zA-Z0-9 ]/g, "");

      // Security: Ensure player name is unique in this room (case-insensitive)
      if (room.players.some((p: any) => p.name.toLowerCase() === safeName.toLowerCase())) {
        throw new GameError('Name already taken in this room');
      }

      const newPlayer = { connectionId, sessionId, name: safeName, score: 0, isDisconnected: false };
      room.players.push(newPlayer);

      await docClient.send(new PutCommand({ TableName: GAMES_TABLE, Item: room }));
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
      const { Item: room } = await docClient.send(new GetCommand({ TableName: GAMES_TABLE, Key: { roomId } }));
      if (!room) throw new GameError('Room not found');

      const player = room.players.find((p: any) => p.sessionId === sessionId);
      if (!player) throw new GameError('Player not found in room');

      if (room.hostId === player.connectionId) {
        room.hostId = connectionId;
      }
      player.connectionId = connectionId;
      player.isDisconnected = false;

      await docClient.send(new PutCommand({ TableName: GAMES_TABLE, Item: room }));
      await docClient.send(new UpdateCommand({
        TableName: CONNECTIONS_TABLE,
        Key: { connectionId },
        UpdateExpression: 'set roomId = :r',
        ExpressionAttributeValues: { ':r': roomId }
      }));

      // Notify the reconnected player of current game state
      await sendMessage(connectionId!, { type: 'gameUpdated', room: getPublicRoom(room) });
      
      // Notify everyone else that the player is back online
      for (const p of room.players) {
        if (!p.isDisconnected && p.connectionId !== connectionId) {
          await sendMessage(p.connectionId, { type: 'gameUpdated', room: getPublicRoom(room) });
        }
      }

    } else if (action === 'startGame') {
      const { Item: room } = await docClient.send(new GetCommand({ TableName: GAMES_TABLE, Key: { roomId } }));
      if (!room || room.hostId !== connectionId) throw new GameError('Unauthorized');

      room.status = 'playing';
      room.startedAt = Date.now(); // lets a reconnecting client tell this game from the last one
      delete room.roundTarget; // Cleanup stale target from a previous elimination game
      if (gameMode) {
        if (!GAME_MODES.includes(gameMode)) {
          throw new GameError('Invalid game mode');
        }
        room.gameMode = gameMode; // Store selected mode!
      }
      room.currentTurnIndex = nextTurnIndex(room.players, -1); // first connected player
      room.messages = [];
      delete room.winner; // Cleanup stale winner state

      // Assign target numbers
      if (room.gameMode === 'elimination') {
        room.roundTarget = randomTarget();
        room.eliminated = [];
        room.roundGuesses = {};
        room.players.forEach((p: any) => delete p.target); // Cleanup stale target from previous modes
      } else {
        const commonTarget = randomTarget();
        room.players.forEach((p: any) => p.target = commonTarget);
      }

      await docClient.send(new PutCommand({ TableName: GAMES_TABLE, Item: room }));

      for (const p of room.players) {
        await sendMessage(p.connectionId, { type: 'gameStarted', room: getPublicRoom(room) });
      }

    } else if (action === 'setGameMode') {
      if (!GAME_MODES.includes(gameMode)) throw new GameError('Invalid game mode');

      // Targeted update: a whole-room Put here could overwrite someone joining at the same moment
      let room: any;
      try {
        const { Attributes } = await docClient.send(new UpdateCommand({
          TableName: GAMES_TABLE,
          Key: { roomId },
          UpdateExpression: 'set gameMode = :m',
          ConditionExpression: 'hostId = :c AND #s = :w',
          ExpressionAttributeNames: { '#s': 'status' },
          ExpressionAttributeValues: { ':m': gameMode, ':c': connectionId, ':w': 'waiting' },
          ReturnValues: 'ALL_NEW'
        }));
        room = Attributes;
      } catch (e: any) {
        if (e.name === 'ConditionalCheckFailedException') throw new GameError('Unauthorized');
        throw e;
      }

      for (const p of room.players) {
        if (!p.isDisconnected) {
          await sendMessage(p.connectionId, { type: 'gameUpdated', room: getPublicRoom(room) });
        }
      }

    } else if (action === 'reaction') {
      if (!REACTIONS.includes(reaction)) throw new GameError('Unknown reaction');
      const { Item: room } = await docClient.send(new GetCommand({ TableName: GAMES_TABLE, Key: { roomId } }));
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
      const { Item: room } = await docClient.send(new GetCommand({ TableName: GAMES_TABLE, Key: { roomId } }));
      if (!room || room.hostId !== connectionId) throw new GameError('Unauthorized');

      room.status = 'waiting';
      delete room.winner;
      delete room.roundTarget;
      room.messages = [];
      room.eliminated = [];
      room.roundGuesses = {};
      room.players.forEach((p: any) => delete p.target);

      await docClient.send(new PutCommand({ TableName: GAMES_TABLE, Item: room }));

      for (const p of room.players) {
        await sendMessage(p.connectionId, { type: 'returnedToLobby', room: getPublicRoom(room) });
      }

    } else if (action === 'kickPlayer') {
      const { Item: room } = await docClient.send(new GetCommand({ TableName: GAMES_TABLE, Key: { roomId } }));
      if (!room) throw new GameError('Room not found');
      if (room.hostId !== connectionId) throw new GameError('Unauthorized');

      const kickedPlayer = room.players.find((p: any) => p.name === targetPlayerName);
      if (!kickedPlayer) throw new GameError('Player not found in room');

      // Remove player from the room list
      room.players = room.players.filter((p: any) => p.name !== targetPlayerName);

      // Save room changes
      await docClient.send(new PutCommand({ TableName: GAMES_TABLE, Item: room }));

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

    } else if (action === 'rematchRequest') {
      const { Item: room } = await docClient.send(new GetCommand({ TableName: GAMES_TABLE, Key: { roomId } }));
      if (!room) throw new GameError('Room not found');

      const host = room.players.find((p: any) => p.connectionId === room.hostId);
      if (host) {
        await sendMessage(host.connectionId, { type: 'rematchRequested', playerName });
      }

    } else if (action === 'guess') {
      const { Item: room } = await docClient.send(new GetCommand({ TableName: GAMES_TABLE, Key: { roomId } }));
      if (!room || room.status !== 'playing') throw new GameError('Game not active');

      const player = room.players.find((p: any) => p.connectionId === connectionId);
      if (!player) throw new GameError('Player not in room');

      // Rate limit: Cooldown check (minimum 800ms between guesses)
      const now = Date.now();
      if (player.lastGuessedAt && now - player.lastGuessedAt < 800) {
        await sendMessage(connectionId!, { type: 'error', message: "Slow down! You are guessing too fast." });
        return { statusCode: 200, body: 'Rate limited' };
      }
      player.lastGuessedAt = now;

      if (!/^-?\d+$/.test(guess)) {
        await sendMessage(connectionId!, { type: 'error', message: "Invalid guess! Must be a number." });
        return { statusCode: 200, body: 'Invalid guess' };
      }

      const num = parseInt(guess);
      if (isNaN(num)) {
        await sendMessage(connectionId!, { type: 'error', message: "Invalid guess! Must be a number." });
        return { statusCode: 200, body: 'Invalid guess' };
      }
      if (num < 1 || num > 100) {
        await sendMessage(connectionId!, { type: 'error', message: "Invalid guess! Must be between 1 and 100." });
        return { statusCode: 200, body: 'Out of range' };
      }

      if (room.gameMode === 'race') {
        if (num === player.target) {
          room.status = 'finished';
          room.winner = player.name;
          await docClient.send(new PutCommand({ TableName: GAMES_TABLE, Item: room }));
          for (const p of room.players) {
            await sendMessage(p.connectionId, { type: 'gameOver', winner: player.name, target: player.target });
          }
        } else {
          const hint = num < player.target ? 'higher' : 'lower';
          await sendMessage(connectionId!, { type: 'guessResult', hint, guess: num });
        }
      } else if (room.gameMode === 'proximity') {
        // TURN BASED LOGIC
        const currentPlayer = room.players[room.currentTurnIndex];
        if (currentPlayer.connectionId !== connectionId) {
          await sendMessage(connectionId!, { type: 'error', message: "It's not your turn!" });
          return { statusCode: 200, body: 'Not turn' };
        }

        if (num === currentPlayer.target) {
          room.status = 'finished';
          room.winner = player.name;
          await docClient.send(new PutCommand({ TableName: GAMES_TABLE, Item: room }));
          for (const p of room.players) {
            await sendMessage(p.connectionId, { type: 'gameOver', winner: player.name, target: currentPlayer.target });
          }
        } else {
          const { heat, label: temp } = heatFor(Math.abs(num - currentPlayer.target));

          room.currentTurnIndex = nextTurnIndex(room.players, room.currentTurnIndex);

          if (!room.messages) room.messages = [];
          room.messages.unshift({ nickname: player.name, message: `Guessed ${num} (${temp})`, guess: num, heat });
          if (room.messages.length > 20) room.messages.pop(); // keep last 20
          
          await docClient.send(new PutCommand({ TableName: GAMES_TABLE, Item: room }));
          
          for (const p of room.players) {
            await sendMessage(p.connectionId, { type: 'gameUpdated', room: getPublicRoom(room) });
          }
          await sendMessage(connectionId!, { type: 'guessResult', hint: temp, hintType: 'temperature', guess: num });
        }
      } else if (room.gameMode === 'elimination') {
        // ELIMINATION LOGIC
        if (!room.eliminated) room.eliminated = [];
        if (!room.roundGuesses) room.roundGuesses = {};

        if (room.eliminated.includes(player.name)) {
          await sendMessage(connectionId!, { type: 'error', message: "You are eliminated!" });
          return { statusCode: 200, body: 'Eliminated' };
        }

        if (Object.prototype.hasOwnProperty.call(room.roundGuesses, player.name)) {
          await sendMessage(connectionId!, { type: 'error', message: "You already guessed this round!" });
          return { statusCode: 200, body: 'Already guessed' };
        }

        room.roundGuesses[player.name] = num;

        const roundMessages = settleEliminationRound(room);
        await docClient.send(new PutCommand({ TableName: GAMES_TABLE, Item: room }));

        // No round messages means we are still waiting: just show who has locked in
        for (const message of roundMessages || [{ type: 'gameUpdated', room: getPublicRoom(room) }]) {
          for (const p of room.players) {
            if (!p.isDisconnected) await sendMessage(p.connectionId, message);
          }
        }
      }
    }

    return { statusCode: 200, body: 'Processed' };
  } catch (error: any) {
    console.error('Logic error:', error);
    const clientMessage = error.name === 'GameError' ? error.message : 'An unexpected server error occurred.';
    await sendMessage(connectionId!, { type: 'error', message: clientMessage });
    return { statusCode: 200, body: 'Error processed' }; 
  }
};
