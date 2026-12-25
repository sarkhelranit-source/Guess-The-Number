/**
 * Runs the real Lambda handlers in-process, with in-memory stand-ins for
 * DynamoDB and API Gateway. Used by the dev server and the backend tests.
 */
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const STUBS = {
  '@aws-sdk/client-dynamodb': `export class DynamoDBClient {}`,
  '@aws-sdk/lib-dynamodb': `
    class Command { constructor(input) { this.input = input; } }
    export class PutCommand extends Command {}
    export class GetCommand extends Command {}
    export class UpdateCommand extends Command {}
    export class DeleteCommand extends Command {}
    const tables = globalThis.__gtnLocal.tables;
    const clone = (v) => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
    const table = (name) => tables[name] ??= new Map();
    // 'a', '#a' or '#a.#b' → ['a', 'b']
    const pathOf = (text, input) => text.split('.').map((part) => {
      if (part === 'status') throw new Error('"status" is reserved in DynamoDB: alias it');
      return part[0] === '#' ? input.ExpressionAttributeNames[part] : part;
    });
    const valueAt = (item, path) => path.reduce((at, key) => at?.[key], item);
    const holds = (condition, item, input) => condition.split(' OR ').some((alt) => alt.split(' AND ').every((term) => {
      const missing = term.trim().match(/^attribute_not_exists\\(([#\\w.]+)\\)$/);
      if (missing) return valueAt(item, pathOf(missing[1], input)) === undefined;
      const [, name, op, ref] = term.trim().match(/^([#\\w.]+) (=|<=) (:\\w+)$/);
      const left = valueAt(item, pathOf(name, input));
      const right = input.ExpressionAttributeValues[ref];
      return left !== undefined && (op === '=' ? left === right : left <= right);
    }));
    const send = async ({ constructor, input }) => {
      const rows = table(input.TableName);
      const check = (current) => {
        if (input.ConditionExpression && !holds(input.ConditionExpression, current, input)) {
          throw Object.assign(new Error('Condition failed'), { name: 'ConditionalCheckFailedException' });
        }
      };
      if (constructor === PutCommand) {
        const id = input.TableName === 'games' ? input.Item.roomId : input.Item.connectionId;
        check(rows.get(id));
        rows.set(id, clone(input.Item));
        return {};
      }
      const key = Object.values(input.Key)[0];
      if (constructor === GetCommand) return { Item: clone(rows.get(key)) };
      if (constructor === DeleteCommand) { rows.delete(key); return {}; }
      const current = rows.get(key);
      check(current);
      const item = { ...input.Key, ...clone(current) };
      const set = input.UpdateExpression.match(/^set ([#\\w.]+) = (:\\w+)$/);
      const remove = input.UpdateExpression.match(/^remove (\\w+)$/);
      if (set) {
        const path = pathOf(set[1], input);
        const parent = valueAt(item, path.slice(0, -1));
        if (!parent) throw new Error('Document path does not exist: ' + set[1]);
        parent[path.at(-1)] = input.ExpressionAttributeValues[set[2]];
      }
      else if (remove) delete item[remove[1]];
      else throw new Error('Unsupported expression: ' + input.UpdateExpression);
      rows.set(key, clone(item));
      return { Attributes: clone(item) };
    };
    export const DynamoDBDocumentClient = { from: () => ({ send }) };`,
  '@aws-sdk/client-apigatewaymanagementapi': `
    export class PostToConnectionCommand { constructor(input) { this.input = input; } }
    export class ApiGatewayManagementApiClient {
      async send({ input }) {
        if (!globalThis.__gtnLocal.deliver(input.ConnectionId, input.Data.toString())) {
          throw Object.assign(new Error('Gone'), { $metadata: { httpStatusCode: 410 } });
        }
      }
    }`,
};

export async function createLocalBackend(deliver, handlersDir = path.join(root, 'backend/src/handlers')) {
  const tables = {};
  globalThis.__gtnLocal = { tables, deliver };
  process.env.GAMES_TABLE_NAME = 'games';
  process.env.CONNECTIONS_TABLE_NAME = 'connections';

  const outdir = await mkdtemp(path.join(tmpdir(), 'gtn-local-'));
  await build({
    entryPoints: ['connect.ts', 'gameLogic.ts'].map((f) => path.join(handlersDir, f)),
    outdir, bundle: true, platform: 'node', format: 'esm', outExtension: { '.js': '.mjs' }, logLevel: 'warning',
    plugins: [{
      name: 'aws-stubs',
      setup(b) {
        b.onResolve({ filter: /^@aws-sdk\// }, (a) => ({ path: a.path, namespace: 'stub' }));
        b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path] }));
      },
    }],
  });
  const load = async (name) => (await import(pathToFileURL(path.join(outdir, `${name}.mjs`)).href)).handler;
  const [connection, logic] = await Promise.all([load('connect'), load('gameLogic')]);
  await rm(outdir, { recursive: true, force: true });

  const context = (connectionId, eventType) => ({ connectionId, eventType, domainName: 'local', stage: 'dev' });
  return {
    rooms: () => (tables.games ??= new Map()),
    connect: (id) => connection({ requestContext: context(id, 'CONNECT') }),
    disconnect: (id) => connection({ requestContext: context(id, 'DISCONNECT') }),
    message: (id, body) => logic({ requestContext: context(id, 'MESSAGE'), body }),
  };
}
