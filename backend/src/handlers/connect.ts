import { APIGatewayProxyHandler } from 'aws-lambda';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, DeleteCommand, GetCommand } from '@aws-sdk/lib-dynamodb';
import { ApiGatewayManagementApiClient, PostToConnectionCommand } from '@aws-sdk/client-apigatewaymanagementapi';
import { getPublicRoom, nextTurnIndex, settleEliminationRound } from '../lib/room';

const client = new DynamoDBClient({});
const docClient = DynamoDBDocumentClient.from(client);
const CONNECTIONS_TABLE = process.env.CONNECTIONS_TABLE_NAME!;
const GAMES_TABLE = process.env.GAMES_TABLE_NAME!;

if (!process.env.GAMES_TABLE_NAME || !process.env.CONNECTIONS_TABLE_NAME) {
  throw new Error("Missing required environment variables: GAMES_TABLE_NAME or CONNECTIONS_TABLE_NAME");
}

export const handler: APIGatewayProxyHandler = async (event) => {
  const connectionId = event.requestContext.connectionId;
  const eventType = event.requestContext.eventType;
  const endpoint = `https://${event.requestContext.domainName}/${event.requestContext.stage}`;
  const apiGateway = new ApiGatewayManagementApiClient({ endpoint });

  if (!connectionId) return { statusCode: 400, body: 'Missing connectionId' };

  try {
    if (eventType === 'CONNECT') {
      console.log('Client connected:', connectionId);
      await docClient.send(new PutCommand({
        TableName: CONNECTIONS_TABLE,
        Item: { connectionId, connectedAt: new Date().toISOString() }
      }));
    } else if (eventType === 'DISCONNECT') {
      console.log('Client disconnected:', connectionId);
      
      const { Item: connection } = await docClient.send(new GetCommand({
        TableName: CONNECTIONS_TABLE,
        Key: { connectionId }
      }));

      if (connection && connection.roomId) {
        const roomId = connection.roomId;
        const { Item: room } = await docClient.send(new GetCommand({
          TableName: GAMES_TABLE,
          Key: { roomId }
        }));

        if (room) {
          let roundMessages: any[] | null = null;
          if (room.status === 'waiting') {
            // Clean Lobby Disconnect: Remove player completely if game hasn't started yet
            room.players = room.players.filter((p: any) => p.connectionId !== connectionId);
          } else {
            // Mark as disconnected if game has started
            const leavingPlayer = room.players.find((p: any) => p.connectionId === connectionId);
            if (leavingPlayer) {
              leavingPlayer.isDisconnected = true;

              // Don't leave everyone else waiting on someone who is gone
              const someoneLeft = room.players.some((p: any) => !p.isDisconnected);
              if (room.status === 'playing' && someoneLeft) {
                if (room.gameMode === 'proximity' && room.players[room.currentTurnIndex] === leavingPlayer) {
                  room.currentTurnIndex = nextTurnIndex(room.players, room.currentTurnIndex);
                } else if (room.gameMode === 'elimination') {
                  roundMessages = settleEliminationRound(room);
                }
              }
            }
          }

          const allDisconnected = room.players.length === 0 || room.players.every((p: any) => p.isDisconnected);

          if (allDisconnected) {
            await docClient.send(new DeleteCommand({
              TableName: GAMES_TABLE,
              Key: { roomId }
            }));
          } else {
            // Host Promotion: Promote another active player to host if current host leaves
            if (room.hostId === connectionId) {
              const activePlayer = room.players.find((p: any) => !p.isDisconnected);
              if (activePlayer) {
                room.hostId = activePlayer.connectionId;
              }
            }

            await docClient.send(new PutCommand({ TableName: GAMES_TABLE, Item: room }));

            const messages = [{ type: 'gameUpdated', room: getPublicRoom(room) }, ...(roundMessages || [])];
            for (const message of messages) {
              for (const p of room.players) {
                if (p.isDisconnected) continue;
                try {
                  await apiGateway.send(new PostToConnectionCommand({
                    ConnectionId: p.connectionId,
                    Data: Buffer.from(JSON.stringify(message))
                  }));
                } catch (e) {
                  // Ignore stale connection errors
                }
              }
            }
          }
        }
      }

      await docClient.send(new DeleteCommand({
        TableName: CONNECTIONS_TABLE,
        Key: { connectionId }
      }));
    }
    return { statusCode: 200, body: 'Success' };
  } catch (error) {
    console.error('Connection error:', error);
    return { statusCode: 500, body: 'Internal server error.' };
  }
};
