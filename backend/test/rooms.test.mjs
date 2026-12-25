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

/** Drops a player and lets their grace period run out, as seen by a player who is still here. */
async function vanish(roomId, id, witness = 'a') {
  const { connectionId } = room(roomId).players.find((p) => p.connectionId === id);
  await backend.disconnect(connectionId);
  room(roomId).players.find((p) => p.connectionId === id).disconnectedAt = 0;
  await send(witness, { action: 'checkAway', roomId });
}
let reloads = 0;
/** Refreshes a player's page. Returns their new connection id. */
async function reload(roomId, id) {
  const { sessionId } = room(roomId).players.find((p) => p.connectionId === id);
  const next = `${id}-${++reloads}`;
  await backend.disconnect(id);
  await backend.connect(next);
  await send(next, { action: 'reconnect', roomId, sessionId });
  return next;
}

/** Puts a running game in a known state: whose turn it is, and the hidden number. */
function rig(roomId, turn, target) {
  const r = room(roomId);
  r.currentTurnIndex = turn;
  if (target !== undefined) r.roundTarget = target;
  r.players.forEach((p) => delete p.lastGuessedAt); // skip the guess cooldown
  return r;
}

test('trap: misses close the shared range, and turns and bounds are enforced', async () => {
  const { roomId, guess } = await setup('trap');
  rig(roomId, 0, 50);
  await guess('b', 10);
  assert.equal(last('b', 'error').message, "It's not your turn!");
  await guess('a', 30);
  await guess('b', 70);
  const pub = last('c', 'gameUpdated').room;
  assert.deepEqual(pub.range, { lo: 31, hi: 69 });
  assert.deepEqual(pub.messages.map((m) => [m.nickname, m.guess, m.hint]), [['Ben', 70, 'lower'], ['Ana', 30, 'higher']]);
  await guess('c', 30);
  assert.equal(last('c', 'error').message, 'Pick a number from 31 to 69.');
  assert.equal(room(roomId).currentTurnIndex, 2);
  assert.ok(!JSON.stringify(inbox).includes('roundTarget'));
});

test('trap: a hit puts you out, resets the range, and the last player wins', async () => {
  const { roomId, guess } = await setup('trap');
  rig(roomId, 1, 50);
  await guess('b', 50);
  const { roundResults, room: pub } = last('a', 'roundEnded');
  assert.deepEqual([roundResults.kind, roundResults.target, roundResults.eliminated], ['trap', 50, ['Ben']]);
  assert.deepEqual([pub.range, pub.currentTurnIndex, pub.target], [{ lo: 1, hi: 100 }, 2, undefined]);
  rig(roomId, 0, 20);
  await guess('a', 20);
  assert.deepEqual([last('a', 'gameOver').winner, last('a', 'gameOver').target], ['Cy', 20]);
});

test('trap: turn skips people who are out or gone, and a lone survivor wins', async () => {
  const { roomId, guess } = await setup('trap');
  rig(roomId, 1, 50);
  await vanish(roomId, 'b');
  assert.equal(last('a', 'gameUpdated').room.currentTurnIndex, 2);
  await guess('c', 10);
  assert.equal(room(roomId).currentTurnIndex, 0);
  await vanish(roomId, 'c');
  await guess('a', 11);
  assert.equal(last('a', 'gameOver').winner, 'Ana');
});

test('trap: the turn reaches someone who comes back when nobody else could play', async () => {
  const { roomId } = await setup('trap');
  const r = rig(roomId, 1, 50);
  r.eliminated = ['Ana'];
  await vanish(roomId, 'c');
  await vanish(roomId, 'b');
  await backend.connect('c2');
  await send('c2', { action: 'reconnect', roomId, sessionId: 's-c' });
  assert.equal(last('c2', 'gameUpdated').room.currentTurnIndex, 2);
});

test('modes: minimum players are enforced, old modes are refused, heist can be solo', async () => {
  const { roomId } = await setup(null, ['a'], false);
  assert.equal(room(roomId).gameMode, 'trap');
  for (const gameMode of ['trap', 'duel', 'elimination']) {
    await send('a', { action: 'startGame', roomId, gameMode });
    assert.equal(last('a', 'error').message, 'This mode needs at least 2 players.');
  }
  await send('a', { action: 'startGame', roomId, gameMode: 'race' });
  assert.equal(last('a', 'error').message, 'Invalid game mode');
  await send('a', { action: 'startGame', roomId, gameMode: 'heist' });
  assert.equal(last('a', 'gameStarted').room.status, 'playing');
});

test('heist: temperatures are shared, and three safes win it', async () => {
  const { roomId, guess } = await setup('heist', ['a', 'b']);
  rig(roomId, 0, 50);
  await guess('a', 40);
  const pub = last('b', 'gameUpdated').room;
  assert.deepEqual([pub.messages[0].heat, pub.heist.left, pub.currentTurnIndex], ['hot', 17, 1]);
  await guess('b', 50);
  const { roundResults, room: next } = last('a', 'roundEnded');
  assert.deepEqual([roundResults.kind, roundResults.safe, roundResults.by, roundResults.left], ['safe', 1, 'Ben', 16]);
  assert.deepEqual([next.heist.safe, next.messages, next.target], [2, [], undefined]);
  rig(roomId, 0, 60); await guess('a', 60);
  rig(roomId, 1, 70); await guess('b', 70);
  const over = last('a', 'gameOver');
  assert.deepEqual([over.crewWon, over.target], [true, 70]);
  assert.deepEqual(last('a', 'gameUpdated').room.heist.opened.map((o) => o.target), [50, 60, 70]);
});

test('heist: running out of guesses loses, even on the guess that opens a safe', async () => {
  const { roomId, guess } = await setup('heist', ['a']);
  rig(roomId, 0, 50).heist.left = 1;
  await guess('a', 10);
  assert.deepEqual([last('a', 'gameOver').crewWon, last('a', 'gameOver').target], [false, 50]);

  await send('a', { action: 'startGame', roomId });
  rig(roomId, 0, 50).heist.left = 1;
  await guess('a', 50);
  assert.equal(last('a', 'roundEnded').roundResults.left, 0);
  assert.equal(last('a', 'gameOver').crewWon, false);
});

const lockIn = (roomId, id, n) => send(id, { action: 'setSecret', roomId, guess: String(n) });

test('duel: numbers set at the same moment all count, and stay secret', async () => {
  const { roomId } = await setup('duel');
  await Promise.all([lockIn(roomId, 'a', 37), lockIn(roomId, 'b', 64), lockIn(roomId, 'c', 91)]);
  assert.deepEqual(room(roomId).secrets, { Ana: 37, Ben: 64, Cy: 91 });
  const pub = last('b', 'gameUpdated').room;
  assert.deepEqual([pub.phase, pub.lockedPlayers.toSorted(), pub.secrets], ['cracking', ['Ana', 'Ben', 'Cy'], undefined]);
  assert.equal(pub.secret, 64);
  const wire = JSON.stringify(inbox.b);
  assert.ok(!/"secrets"|:37\b|:91\b/.test(wire));
});

test('duel: a number cannot be changed, and guessing waits for everyone', async () => {
  const { roomId, guess } = await setup('duel', ['a', 'b']);
  await lockIn(roomId, 'a', 0);
  assert.match(last('a', 'error').message, /between 1 and 100/);
  await lockIn(roomId, 'a', 37);
  await lockIn(roomId, 'a', 38);
  assert.equal(last('a', 'error').message, 'Your number is already locked in!');
  assert.equal(room(roomId).secrets.Ana, 37);
  await guess('a', 5);
  assert.match(last('a', 'error').message, /Not everyone/);
});

test('duel: hints are private to the guesser, a crack puts the owner out, the last safe wins', async () => {
  const { roomId } = await setup('duel');
  for (const [id, n] of [['a', 37], ['b', 64], ['c', 91]]) await lockIn(roomId, id, n);
  const crack = (id, targetPlayerName, n) => send(id, { action: 'guess', roomId, guess: String(n), targetPlayerName });
  rig(roomId, 0);
  await crack('a', 'Ana', 37);
  assert.match(last('a', 'error').message, /your own safe/);
  await crack('a', 'Ben', 50);
  const [mine, target, other] = ['a', 'b', 'c'].map((id) => last(id, 'gameUpdated').room);
  assert.deepEqual([mine.messages[0].guess, mine.messages[0].hint, mine.ranges.Ben], [50, 'higher', { lo: 51, hi: 100 }]);
  for (const seen of [target, other]) {
    const { at, ...entry } = seen.messages[0];
    assert.deepEqual(entry, { nickname: 'Ana', target: 'Ben', hint: 'missed' });
    assert.ok(!/:5[01]\b/.test(JSON.stringify({ ...seen, startedAt: 0, messages: [entry] })));
  }
  assert.deepEqual(other.ranges.Ben, { lo: 1, hi: 100 });
  rig(roomId, 2);
  await crack('c', 'Ben', 64);
  const pub = last('a', 'gameUpdated').room;
  assert.deepEqual([pub.eliminated, pub.messages[0].hint, pub.currentTurnIndex], [['Ben'], 'cracked', 0]);
  await crack('a', 'Ben', 64);
  assert.match(last('a', 'error').message, /still shut/);
  rig(roomId, 0);
  await crack('a', 'Cy', 91);
  assert.deepEqual([last('b', 'gameOver').winner, last('b', 'gameOver').target], ['Ana', 37]);
  assert.deepEqual(last('b', 'gameUpdated').room.secrets, { Ana: 37, Ben: 64, Cy: 91 });
});

test('duel: a drop-out without a number is out, one with a number can still be cracked', async () => {
  const { roomId } = await setup('duel');
  await lockIn(roomId, 'a', 37); await lockIn(roomId, 'b', 64);
  assert.equal(room(roomId).phase, 'setting');
  await vanish(roomId, 'c');
  assert.deepEqual([room(roomId).phase, room(roomId).eliminated], ['cracking', ['Cy']]);
  await vanish(roomId, 'b');
  assert.equal(room(roomId).currentTurnIndex, 0);
  await send('a', { action: 'guess', roomId, guess: '64', targetPlayerName: 'Ben' });
  assert.equal(last('a', 'gameOver').winner, 'Ana');
});

test('duel: only the owner gets their number back after a reconnect', async () => {
  const { roomId } = await setup('duel', ['a', 'b']);
  await lockIn(roomId, 'a', 37); await lockIn(roomId, 'b', 64);
  rig(roomId, 0);
  await send('a', { action: 'guess', roomId, guess: '50', targetPlayerName: 'Ben' });
  await backend.disconnect('a');
  assert.equal(last('b', 'gameUpdated').room.secret, 64); // a rival dropping keeps our own view
  await backend.connect('a2');
  inbox = {};
  await send('a2', { action: 'reconnect', roomId, sessionId: 's-a' });
  const back = last('a2', 'gameUpdated').room;
  assert.deepEqual([back.secret, back.ranges.Ben, back.messages[0].guess], [37, { lo: 51, hi: 100 }, 50]);
  assert.ok(!JSON.stringify(inbox.a2).includes(':64'));
  assert.ok(!/:37\b|:50\b/.test(JSON.stringify(inbox.b)));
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
  await vanish(roomId, 'c');
  assert.deepEqual(last('a', 'roundEnded').roundResults.eliminated, ['Ben', 'Cy']);
  assert.equal(last('a', 'gameOver').winner, 'Ana');
});

test('elimination: the only guesser left wins', async () => {
  const { roomId, guess } = await setup('elimination', ['a', 'b']);
  await vanish(roomId, 'b');
  assert.equal(room(roomId).status, 'playing');
  await guess('a', 1);
  assert.equal(last('a', 'gameOver').winner, 'Ana');
});

test('setGameMode: host only, waiting only, everyone is told', async () => {
  const { roomId } = await setup(null, ['a', 'b'], false);
  await send('b', { action: 'setGameMode', roomId, gameMode: 'heist' });
  assert.equal(last('b', 'error').message, 'Unauthorized');
  assert.equal(room(roomId).gameMode, 'trap');
  await send('a', { action: 'setGameMode', roomId, gameMode: 'elimination' });
  assert.equal(last('b', 'gameUpdated').room.gameMode, 'elimination');
  await send('a', { action: 'setGameMode', roomId, gameMode: 'nope' });
  assert.equal(last('a', 'error').message, 'Invalid game mode');
  await send('a', { action: 'startGame', roomId });
  await send('a', { action: 'setGameMode', roomId, gameMode: 'heist' });
  assert.equal(room(roomId).gameMode, 'elimination');
});

test('reaction: allow-listed, members only, one per second', async () => {
  const { roomId } = await setup('heist', ['a', 'b']);
  await send('a', { action: 'reaction', roomId, reaction: 'fire' });
  await send('a', { action: 'reaction', roomId, reaction: 'wow' });
  assert.deepEqual(inbox.b.filter((m) => m.type === 'reaction'), [{ type: 'reaction', playerName: 'Ana', reaction: 'fire' }]);
  await send('b', { action: 'reaction', roomId, reaction: '<b>' });
  assert.equal(last('b', 'error').message, 'Unknown reaction');
  await backend.connect('z');
  await send('z', { action: 'reaction', roomId, reaction: 'fire' });
  assert.equal(last('z', 'error').message, 'Player not in room');
});

test('reload: every mode carries on exactly where it was, even alone or all at once', async () => {
  for (const mode of ['trap', 'duel', 'heist', 'elimination']) {
    const { roomId } = await setup(mode, ['a', 'b']);
    rig(roomId, 0);
    const { version, expiresAt, players, hostId, ...before } = structuredClone(room(roomId));
    await backend.disconnect('b'); // both pages refresh together
    const a = await reload(roomId, 'a');
    await backend.connect('b2');
    await send('b2', { action: 'reconnect', roomId, sessionId: 's-b' });
    const { version: v, expiresAt: x, players: after, hostId: host, ...now } = room(roomId);
    assert.deepEqual(now, before, mode);
    assert.equal(host, a, mode);
    assert.deepEqual(after.map((p) => [p.name, p.isDisconnected, p.gone]), [['Ana', false, undefined], ['Ben', false, undefined]]);
    assert.equal(last(a, 'gameUpdated').room.hostName, 'Ana');
  }
  const solo = await setup('heist', ['a']);
  assert.equal(last(await reload(solo.roomId, 'a'), 'gameUpdated').room.status, 'playing');
});

test('reload: the lobby keeps the host, and friends can join while they are away', async () => {
  const { roomId } = await setup(null, ['a'], false);
  await backend.disconnect('a');
  await backend.connect('b');
  await send('b', { action: 'joinRoom', roomId, playerName: 'Ben', sessionId: 's-b' });
  assert.equal(last('b', 'playerJoined').room.hostName, 'Ana');
  await backend.connect('a2');
  await send('a2', { action: 'reconnect', roomId, sessionId: 's-a' });
  await send('a2', { action: 'startGame', roomId, gameMode: 'trap' });
  assert.equal(last('b', 'gameStarted').room.hostName, 'Ana');
});

test('away: asking early changes nothing, asking late passes on the turn and the host role', async () => {
  const { roomId } = await setup('trap', ['a', 'b', 'c']);
  rig(roomId, 0);
  await backend.disconnect('a');
  await send('b', { action: 'checkAway', roomId });
  assert.deepEqual([room(roomId).currentTurnIndex, room(roomId).hostId], [0, 'a']);
  room(roomId).players[0].disconnectedAt = Date.now() - 16_000;
  await Promise.all(['b', 'c'].map((id) => send(id, { action: 'checkAway', roomId })));
  assert.deepEqual([room(roomId).currentTurnIndex, room(roomId).hostId], [1, 'b']);
  assert.equal(inbox.b.filter((m) => m.type === 'gameUpdated').length, 2); // dropped, then gone: told once each
});

test('leave: takes effect at once, and an emptied room is closed', async () => {
  const { roomId } = await setup('trap', ['a', 'b', 'c']);
  rig(roomId, 0);
  await send('a', { action: 'leaveRoom', roomId });
  await backend.disconnect('a');
  assert.deepEqual([room(roomId).currentTurnIndex, room(roomId).hostId], [1, 'b']);
  assert.equal(inbox.b.filter((m) => m.type === 'gameUpdated').length, 1);

  const lobby = await setup(null, ['a'], false);
  await send('a', { action: 'leaveRoom', roomId: lobby.roomId });
  await backend.connect('z');
  await send('z', { action: 'joinRoom', roomId: lobby.roomId, playerName: 'Zed', sessionId: 's-z' });
  assert.equal(last('z', 'error').message, 'Room not found');
});

test('saving: overlapping events never undo each other', async () => {
  const { roomId, guess } = await setup('elimination');
  room(roomId).roundTarget = 50;
  // The old connection's drop is handled at the same moment as the new one's return, and two guesses
  await backend.connect('c2');
  await Promise.all([
    backend.disconnect('c'), send('c2', { action: 'reconnect', roomId, sessionId: 's-c' }), guess('a', 50), guess('b', 45),
  ]);
  const { players, roundGuesses } = room(roomId);
  assert.deepEqual(roundGuesses, { Ana: 50, Ben: 45 });
  assert.deepEqual([players[2].connectionId, players[2].isDisconnected], ['c2', false]);
});
