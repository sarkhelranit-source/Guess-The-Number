/** Reading and writing rooms, safe against two events changing the same room at once. */
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';

if (!process.env.GAMES_TABLE_NAME || !process.env.CONNECTIONS_TABLE_NAME) {
  throw new Error('Missing required environment variables: GAMES_TABLE_NAME or CONNECTIONS_TABLE_NAME');
}

export const docClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));
export const GAMES_TABLE = process.env.GAMES_TABLE_NAME;
export const CONNECTIONS_TABLE = process.env.CONNECTIONS_TABLE_NAME;

const ROOM_LIFETIME = 6 * 60 * 60; // seconds since the last change; DynamoDB TTL clears the row later
const MAX_TRIES = 8;

class ConflictError extends Error {}

export const loadRoom = async (roomId?: string): Promise<any> => {
  if (!roomId) return undefined;
  const { Item: room } = await docClient.send(new GetCommand({ TableName: GAMES_TABLE, Key: { roomId }, ConsistentRead: true }));
  return room?.expiresAt && room.expiresAt < Date.now() / 1000 ? undefined : room;
};

/** Saves a room only if nobody else has saved it since it was loaded. Use inside `retryOnConflict`. */
export const saveRoom = async (room: any, isNew = false) => {
  const seen = room.version;
  const Item = { ...room, version: (seen ?? 0) + 1, expiresAt: Math.floor(Date.now() / 1000) + ROOM_LIFETIME };
  const condition = isNew ? { ConditionExpression: 'attribute_not_exists(roomId)' }
    : seen === undefined ? { ConditionExpression: 'attribute_not_exists(#v)', ExpressionAttributeNames: { '#v': 'version' } }
      : { ConditionExpression: '#v = :seen', ExpressionAttributeNames: { '#v': 'version' }, ExpressionAttributeValues: { ':seen': seen } };
  try {
    await docClient.send(new PutCommand({ TableName: GAMES_TABLE, Item, ...condition }));
  } catch (e: any) {
    if (e.name === 'ConditionalCheckFailedException') throw new ConflictError('Room changed while we were working on it');
    throw e;
  }
  room.version = Item.version;
};

/** Runs load-change-save work again from the start if someone else saved first. */
export const retryOnConflict = async <T>(work: () => Promise<T>): Promise<T> => {
  for (let tries = 1; ; tries++) {
    try {
      return await work();
    } catch (e) {
      if (!(e instanceof ConflictError) || tries === MAX_TRIES) throw e;
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 40 * tries));
    }
  }
};
