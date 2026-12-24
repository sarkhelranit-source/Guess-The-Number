import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { createLocalBackend } from '../../scripts/local-backend.mjs';

let inbox = {};
const backend = await createLocalBackend((id, data) => { (inbox[id] ??= []).push(JSON.parse(data)); return true; });
const send = (id, body) => backend.message(id, JSON.stringify(body));
const last = (id, type) => (inbox[id] || []).filter((m) => m.type === type).at(-1);
const room = (roomId) => backend.rooms().get(roomId);
const names = { a: 'Ana', b: 'Ben', c: 'Cy' };

beforeEach(() => { inbox = {}; backend.rooms().clear(); });

async function setup(gameMode, ids = ['a', 'b', 'c'], start = true) {
  for (const id of ids) await backend.connect(id);
  await send('a', { action: 'createRoom', playerName: 'Ana', sessionId: 's-a' });
  const { roomId } = last('a', 'roomCreated').room;
  for (const id of ids.slice(1)) await send(id, { action: 'joinRoom', roomId, playerName: names[id], sessionId: `s-${id}` });
  if (start) await send('a', { action: 'startGame', roomId, gameMode });
  const guess = (id, n) => send(id, { action: 'guess', roomId, guess: String(n) });
  return { roomId, guess };
}

test('proximity: turn skips disconnected players, including mid-turn drops', async () => {
  const { roomId, guess } = await setup('proximity');
  room(roomId).players.forEach((p) => { p.target = 90; });
  await backend.disconnect('b');
  await guess('a', 10);
  assert.equal(room(roomId).currentTurnIndex, 2);
  assert.deepEqual([last('a', 'gameUpdated').room.messages[0].guess, last('a', 'gameUpdated').room.messages[0].heat], [10, 'freezing']);
  await backend.disconnect('c');
  assert.equal(room(roomId).currentTurnIndex, 0);
  assert.equal(last('a', 'gameUpdated').room.currentTurnIndex, 0);
});

test('elimination: locks are public, guesses and target are not', async () => {
  const { roomId, guess } = await setup('elimination');
  room(roomId).roundTarget = 50;
  await guess('a', 37);
  const update = last('b', 'gameUpdated').room;
  assert.deepEqual(update.lockedPlayers, ['Ana']);
  const wire = JSON.stringify(inbox.b);
  for (const secret of ['roundTarget', 'roundGuesses', 'connectionId', 'sessionId', 'hostId', '37']) {
    assert.ok(!wire.includes(`"${secret}"`) && !wire.includes(':37'), secret);
  }
  assert.ok(!('target' in update.players[0]));
});

test('elimination: furthest goes out, next round starts clean', async () => {
  const { roomId, guess } = await setup('elimination');
  room(roomId).roundTarget = 50;
  await guess('a', 50); await guess('b', 45); await guess('c', 90);
  const { roundResults, room: pub } = last('a', 'roundEnded');
  assert.deepEqual(roundResults.eliminated, ['Cy']);
  assert.equal(roundResults.target, 50);
  assert.deepEqual(pub.lockedPlayers, []);
  assert.equal(room(roomId).status, 'playing');
});

test('elimination: everyone equally far is a tie and nobody goes out', async () => {
  const { roomId, guess } = await setup('elimination', ['a', 'b']);
  room(roomId).roundTarget = 50;
  await guess('a', 40); await guess('b', 60);
  assert.equal(last('a', 'roundEnded').roundResults.isTiebreaker, true);
  assert.deepEqual(room(roomId).eliminated, []);
});

test('elimination: a drop-out who never guessed resolves the round and is out', async () => {
  const { roomId, guess } = await setup('elimination');
  room(roomId).roundTarget = 50;
  await guess('a', 50); await guess('b', 40);
  assert.equal(last('a', 'roundEnded'), undefined);
  await backend.disconnect('c');
  assert.deepEqual(last('a', 'roundEnded').roundResults.eliminated, ['Ben', 'Cy']);
  assert.equal(last('a', 'gameOver').winner, 'Ana');
});

test('elimination: the only guesser left wins', async () => {
  const { roomId, guess } = await setup('elimination', ['a', 'b']);
  await backend.disconnect('b');
  assert.equal(room(roomId).status, 'playing');
  await guess('a', 1);
  assert.equal(last('a', 'gameOver').winner, 'Ana');
});

test('setGameMode: host only, waiting only, everyone is told', async () => {
  const { roomId } = await setup(null, ['a', 'b'], false);
  await send('b', { action: 'setGameMode', roomId, gameMode: 'proximity' });
  assert.equal(last('b', 'error').message, 'Unauthorized');
  assert.equal(room(roomId).gameMode, 'race');
  await send('a', { action: 'setGameMode', roomId, gameMode: 'elimination' });
  assert.equal(last('b', 'gameUpdated').room.gameMode, 'elimination');
  await send('a', { action: 'setGameMode', roomId, gameMode: 'nope' });
  assert.equal(last('a', 'error').message, 'Invalid game mode');
  await send('a', { action: 'startGame', roomId });
  await send('a', { action: 'setGameMode', roomId, gameMode: 'race' });
  assert.equal(room(roomId).gameMode, 'elimination');
});

test('reaction: allow-listed, members only, one per second', async () => {
  const { roomId } = await setup('race', ['a', 'b']);
  await send('a', { action: 'reaction', roomId, reaction: 'fire' });
  await send('a', { action: 'reaction', roomId, reaction: 'wow' });
  assert.deepEqual(inbox.b.filter((m) => m.type === 'reaction'), [{ type: 'reaction', playerName: 'Ana', reaction: 'fire' }]);
  await send('b', { action: 'reaction', roomId, reaction: '<b>' });
  assert.equal(last('b', 'error').message, 'Unknown reaction');
  await backend.connect('z');
  await send('z', { action: 'reaction', roomId, reaction: 'fire' });
  assert.equal(last('z', 'error').message, 'Player not in room');
});

test('race: private hints, first correct guess wins', async () => {
  const { roomId, guess } = await setup('race', ['a', 'b']);
  room(roomId).players.forEach((p) => { p.target = 30; });
  await guess('a', 50);
  assert.equal(last('a', 'guessResult').hint, 'lower');
  assert.equal(last('b', 'guessResult'), undefined);
  await guess('b', 30);
  assert.deepEqual([last('a', 'gameOver').winner, last('a', 'gameOver').target], ['Ben', 30]);
});
