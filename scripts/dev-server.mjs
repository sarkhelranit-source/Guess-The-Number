/** Local game server: `npm run dev:server`, then set VITE_WS_URL=ws://localhost:3001 */
import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { createLocalBackend } from './local-backend.mjs';

const port = Number(process.env.PORT || 3001);
const sockets = new Map();
const backend = await createLocalBackend((id, data) => {
  const socket = sockets.get(id);
  if (!socket || socket.readyState !== socket.OPEN) return false;
  socket.send(data);
  return true;
}, process.env.HANDLERS_DIR);

// One at a time, so events are handled in the order they arrive
let queue = Promise.resolve();
const enqueue = (job) => { queue = queue.then(job).catch((e) => console.error(e)); };

new WebSocketServer({ port, host: process.env.HOST || '127.0.0.1' }).on('connection', (socket) => {
  const id = randomUUID();
  sockets.set(id, socket);
  enqueue(() => backend.connect(id));
  socket.on('message', (data) => enqueue(() => backend.message(id, data.toString())));
  socket.on('close', () => { sockets.delete(id); enqueue(() => backend.disconnect(id)); });
}).on('listening', () => console.log(`Local game server on ws://localhost:${port}`));
