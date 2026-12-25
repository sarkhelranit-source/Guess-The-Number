import { APIGatewayProxyHandler } from 'aws-lambda';
import { PutCommand, DeleteCommand, GetCommand } from '@aws-sdk/lib-dynamodb';
import { ApiGatewayManagementApiClient, PostToConnectionCommand } from '@aws-sdk/client-apigatewaymanagementapi';
import { dropPlayer, messageFor } from '../lib/room';
import { CONNECTIONS_TABLE, docClient, loadRoom, retryOnConflict, saveRoom } from '../lib/store';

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

      await retryOnConflict(async () => {
        const room = await loadRoom(connection?.roomId);
        // Already back on a newer connection, or left on purpose: nothing to do
        const player = room?.players.find((p: any) => p.connectionId === connectionId && !p.isDisconnected);
        if (!player) return;

        const messages = dropPlayer(room, player);
        await saveRoom(room);
        for (const message of messages) {
          for (const p of room.players) {
            if (p.isDisconnected) continue;
            try {
              await apiGateway.send(new PostToConnectionCommand({
                ConnectionId: p.connectionId,
                Data: Buffer.from(JSON.stringify(messageFor(message, room, p.name)))
              }));
            } catch (e) {
              // Ignore stale connection errors
            }
          }
        }
      });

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
