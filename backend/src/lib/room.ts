/** Room rules shared by the game-logic and connect/disconnect handlers. */

export const GAME_MODES = ['trap', 'duel', 'heist', 'elimination'];
export const DEFAULT_MODE = 'trap';
export const MIN_PLAYERS: Record<string, number> = { trap: 2, duel: 2, heist: 1, elimination: 2 };
export const HEIST_SAFES = 3;
export const HEIST_GUESSES = 18; // shared by the whole crew, across all safes
export const REACTIONS = ['laugh', 'wow', 'fire', 'cold', 'clap'];

// A dropped connection is usually a refresh or a phone switching apps, so nothing happens to the
// player until this long has passed. `isDisconnected` means no connection now, `gone` means given up on.
export const PLAYING_GRACE = 15_000;
export const LOBBY_GRACE = 120_000; // long enough to send the invite from another app

// How long everyone waits for a player who is connected but not playing
export const TURN_LIMIT = 30_000;
export const MAX_MISSED = 2; // time-outs in a row before the others carry on without them
const REVEAL_PAUSE = 5_000; // clients show a round's result for this long before anyone can play

/** A broken rule the player should be told about, as opposed to a server fault. */
export class GameError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GameError';
  }
}

export const randomTarget = () => Math.floor(Math.random() * 100) + 1;

const hasGuessed = (room: any, name: string) =>
  Object.prototype.hasOwnProperty.call(room.roundGuesses || {}, name);

/** Whether the clock counts: there is no hurry when nobody else is here to be kept waiting. */
const isTimed = (room: any) =>
  room.status === 'playing' && Boolean(room.turnDeadline) && room.players.filter((p: any) => !p.gone).length > 1;

/** Gives whoever must act next their full time. */
const startClock = (room: any, pause = 0) => { room.turnDeadline = Date.now() + TURN_LIMIT + pause; };

/**
 * Strips secrets (ids, targets, round guesses, safe numbers) before a room is sent to clients.
 * In a duel, `viewer` also gets their own number and the hints they earned; nobody else's are included.
 */
export const getPublicRoom = (room: any, viewer?: string) => {
  if (!room) return room;
  const { hostId, roundTarget, roundGuesses, secrets, ranges, expiresAt, turnDeadline, ...publicRoom } = room;
  // Time left rather than a time of day, because clients' clocks can be wrong
  if (isTimed(room)) publicRoom.turnLeft = Math.max(0, turnDeadline - Date.now());
  if (room.gameMode === 'duel') {
    publicRoom.secret = (viewer && secrets?.[viewer]) ?? null;
    publicRoom.ranges = (viewer && ranges?.[viewer]) || {};
    publicRoom.messages = (room.messages || []).map((m: any) => (
      m.hint === 'cracked' || (viewer && m.nickname === viewer) ? m : { nickname: m.nickname, target: m.target, hint: 'missed', at: m.at }
    ));
  }
  const hostPlayer = room.players?.find((p: any) => p.connectionId === hostId);
  publicRoom.hostName = hostPlayer ? hostPlayer.name : (room.players?.[0]?.name || '');
  // Names only: who has locked in is public, what they chose is not.
  publicRoom.lockedPlayers = Object.keys((room.gameMode === 'duel' ? secrets : roundGuesses) || {});
  // Once the game is over the numbers are public, so a reconnecting player can see them.
  if (room.status === 'finished') {
    publicRoom.target = finalNumber(room);
    if (secrets) publicRoom.secrets = secrets;
  }
  if (room.players) {
    publicRoom.players = room.players.map((p: any) => {
      const { connectionId, sessionId, lastGuessedAt, disconnectedAt, missed, ...publicPlayer } = p;
      return publicPlayer;
    });
  }
  return publicRoom;
};

/** The number shown on the result screen: the winner's own in a duel, otherwise the last target. */
const finalNumber = (room: any) => (room.gameMode === 'duel' ? room.secrets?.[room.winner] : room.roundTarget);

export const heatFor = (diff: number) => {
  if (diff <= 5) return 'boiling';
  if (diff <= 15) return 'hot';
  if (diff <= 30) return 'warm';
  if (diff <= 50) return 'cold';
  return 'freezing';
};

/** Index of the next player still in the game after `from`, wrapping around. */
export const nextTurnIndex = (players: any[], from: number, out: string[] = []) => {
  for (let step = 1; step <= players.length; step++) {
    const index = (from + step) % players.length;
    if (!players[index].gone && !out.includes(players[index].name)) return index;
  }
  return (from + 1) % players.length;
};

const passTurn = (room: any, pause = 0) => {
  room.currentTurnIndex = nextTurnIndex(room.players, room.currentTurnIndex, room.eliminated);
  startClock(room, pause);
};
const randomTurn = (room: any) =>
  nextTurnIndex(room.players, Math.floor(Math.random() * room.players.length) - 1, room.eliminated);

/** Moves the turn on if whoever holds it is gone or out. */
export const ensureTurn = (room: any) => {
  const holder = room.players[room.currentTurnIndex];
  if (!holder || holder.gone || room.eliminated?.includes(holder.name)) passTurn(room);
};

/** Forgets everything the last game left behind. */
export const clearGame = (room: any) => {
  for (const key of ['winner', 'crewWon', 'roundTarget', 'range', 'ranges', 'phase', 'secrets', 'heist', 'turnDeadline']) delete room[key];
  for (const p of room.players) {
    delete p.missed;
    if (!p.isDisconnected) delete p.gone; // was only idle, so they are in the next game
  }
  room.messages = [];
  room.eliminated = [];
  room.roundGuesses = {};
};

/** Sets the room up for a new game in its current mode. */
export const startMode = (room: any) => {
  clearGame(room);
  room.currentTurnIndex = randomTurn(room);
  startClock(room);
  if (room.gameMode === 'duel') {
    room.phase = 'setting';
    room.secrets = {};
    return;
  }
  room.roundTarget = randomTarget();
  if (room.gameMode === 'trap') room.range = { lo: 1, hi: 100 };
  if (room.gameMode === 'heist') room.heist = { safe: 1, safes: HEIST_SAFES, left: HEIST_GUESSES, opened: [] };
};

/**
 * The copy of a message that one player may see. Call it after saving: the room carries its saved
 * version, so clients can ignore an older room that reaches them late.
 */
export const messageFor = (message: any, room: any, name: string) => {
  if (!message.room) return message;
  const seen = room.gameMode === 'duel' ? getPublicRoom(room, name) : message.room;
  return { ...message, room: { ...seen, version: room.version } };
};

const updated = (room: any) => ({ type: 'gameUpdated', room: getPublicRoom(room) });

const finish = (room: any, winner: string, delay = 0) => {
  room.status = 'finished';
  room.winner = winner;
  return { type: 'gameOver', winner, target: finalNumber(room), delay };
};

/** Newest first, latest 60. `at` lets clients tell a new entry from a resent one. */
const record = (room: any, entry: any) => {
  room.messages = [{ ...entry, at: Date.now() }, ...(room.messages || [])].slice(0, 60);
};

const narrow = (range: any, num: number, target: number) => {
  if (num < target) range.lo = Math.max(range.lo, num + 1);
  else range.hi = Math.min(range.hi, num - 1);
  return num < target ? 'higher' : 'lower';
};

const requireTurn = (room: any, player: any) => {
  if (room.eliminated.includes(player.name)) throw new GameError("You're out of this game!");
  if (room.players[room.currentTurnIndex] !== player) throw new GameError("It's not your turn!");
};

/** Silent Alarm: the open range closes in, and whoever hits the number is out. */
export const playTrap = (room: any, player: any, num: number): any[] => {
  requireTurn(room, player);
  const { lo, hi } = room.range;
  if (num < lo || num > hi) throw new GameError(lo === hi ? `Only ${lo} is left!` : `Pick a number from ${lo} to ${hi}.`);

  const stillIn = () => room.players.filter((p: any) => !p.gone && !room.eliminated.includes(p.name));
  if (stillIn().length === 1) return [finish(room, player.name)]; // everyone else has gone

  const target = room.roundTarget;
  if (num !== target) {
    record(room, { nickname: player.name, guess: num, hint: narrow(room.range, num, target) });
    passTurn(room);
    return [updated(room)];
  }

  room.eliminated.push(player.name);
  const survivors = stillIn();
  const ending = survivors.length === 1 ? [finish(room, survivors[0].name, 5000)] : [];
  if (!ending.length) {
    room.roundTarget = randomTarget();
    room.range = { lo: 1, hi: 100 };
    room.messages = [];
    passTurn(room, REVEAL_PAUSE);
  }
  return [{
    type: 'roundEnded',
    room: getPublicRoom(room),
    roundResults: { kind: 'trap', target, guesses: [{ name: player.name, guess: num, diff: 0 }], eliminated: [player.name] },
  }, ...ending];
};

/** Heist Crew: everyone shares the guesses and the temperature hints. */
export const playHeist = (room: any, player: any, num: number): any[] => {
  requireTurn(room, player);
  const { heist } = room;
  const target = room.roundTarget;
  heist.left -= 1;
  passTurn(room);

  const end = (crewWon: boolean, delay = 0) => {
    room.crewWon = crewWon;
    return { ...finish(room, crewWon ? 'The crew' : 'No one', delay), crewWon };
  };

  if (num !== target) {
    record(room, { nickname: player.name, guess: num, heat: heatFor(Math.abs(num - target)) });
    const ending = heist.left === 0 ? [end(false)] : [];
    return [updated(room), ...ending];
  }

  const tries = room.messages.map(({ guess, heat }: any) => ({ guess, heat })).reverse();
  heist.opened.push({ target, tries });
  room.messages = [];
  if (heist.opened.length === heist.safes) {
    const ending = end(true);
    return [updated(room), ending];
  }

  const opened = heist.safe;
  // Out of guesses: leave the target alone so the result shows a number they really tried
  const ending = heist.left === 0 ? [end(false, 5000)] : [];
  if (!ending.length) {
    heist.safe += 1;
    room.roundTarget = randomTarget();
    startClock(room, REVEAL_PAUSE);
  }
  return [{
    type: 'roundEnded',
    room: getPublicRoom(room),
    roundResults: { kind: 'safe', target, guesses: tries, eliminated: [], by: player.name, safe: opened, safes: heist.safes, left: heist.left },
  }, ...ending];
};

/** Vault Duel: guess a rival's number. Only the guesser sees the hint; the rest just hear that it missed. */
export const playDuel = (room: any, player: any, num: number, targetName: string): any[] => {
  if (room.phase !== 'cracking') throw new GameError('Not everyone has set their number yet.');
  requireTurn(room, player);
  if (targetName === player.name) throw new GameError("You can't crack your own safe!");
  if (!room.players.some((p: any) => p.name === targetName) || room.eliminated.includes(targetName)) {
    throw new GameError('Pick a safe that is still shut.');
  }

  const secret = room.secrets[targetName];
  if (num !== secret) {
    record(room, { nickname: player.name, target: targetName, guess: num, hint: narrow(room.ranges[player.name][targetName], num, secret) });
    passTurn(room);
    return [updated(room)];
  }

  room.eliminated.push(targetName);
  record(room, { nickname: player.name, target: targetName, guess: num, hint: 'cracked' });
  const remaining = room.players.filter((p: any) => !room.eliminated.includes(p.name));
  const ending = remaining.length === 1 ? [finish(room, remaining[0].name, 2500)] : [];
  if (!ending.length) passTurn(room);
  return [updated(room), ...ending];
};

/** Opens a duel once every player still here has a number, or time is up. Null while still waiting. */
export const settleDuelSetup = (room: any, timeUp = false): any[] | null => {
  if (room.phase !== 'setting') return null;
  const isSet = (p: any) => Object.prototype.hasOwnProperty.call(room.secrets, p.name);
  const missing = room.players.filter((p: any) => !isSet(p));
  const ready = room.players.filter(isSet);
  if (!ready.length || (!timeUp && missing.some((p: any) => !p.gone))) return null;

  room.eliminated = missing.map((p: any) => p.name);
  room.phase = 'cracking';
  // What each player has worked out about each rival
  room.ranges = Object.fromEntries(ready.map((p: any) => [
    p.name, Object.fromEntries(ready.filter((r: any) => r !== p).map((r: any) => [r.name, { lo: 1, hi: 100 }])),
  ]));
  const ending = ready.length === 1 ? [finish(room, ready[0].name)] : [];
  if (!ending.length) {
    room.currentTurnIndex = randomTurn(room);
    startClock(room);
  }
  return [updated(room), ...ending];
};

/** Keeps a running game moving after someone is gone. Returns extra messages to broadcast, if any. */
const settleAfterGone = (room: any): any[] => {
  if (room.status !== 'playing') return [];
  if (room.gameMode === 'elimination') return settleEliminationRound(room) || [];
  if (room.phase === 'setting') return settleDuelSetup(room) || [];
  ensureTurn(room);
  return [];
};

/** Hands the host role on, but only once the host is gone for good. */
const ensureHost = (room: any) => {
  const host = room.players.find((p: any) => p.connectionId === room.hostId);
  const next = room.players.find((p: any) => !p.isDisconnected && !p.gone);
  if ((!host || host.gone) && next) room.hostId = next.connectionId;
};

/** Gives up on these players: out of the lobby, or skipped for the rest of the game. */
const giveUpOn = (room: any, leavers: any[]): any[] => {
  if (room.status === 'waiting') room.players = room.players.filter((p: any) => !leavers.includes(p));
  else leavers.forEach((p) => { p.gone = true; });

  ensureHost(room);
  const extra = room.players.some((p: any) => !p.gone) ? settleAfterGone(room) : [];
  return [updated(room), ...extra];
};

/** The connection dropped. They keep their place, their turn and the host role for now. */
export const dropPlayer = (room: any, player: any): any[] => {
  player.isDisconnected = true;
  player.disconnectedAt = Date.now();
  return [updated(room)];
};

/** The player chose to leave, so there is nothing to wait for. */
export const removePlayer = (room: any, player: any): any[] => {
  player.isDisconnected = true;
  return giveUpOn(room, [player]);
};

/** Gives up on anyone whose grace period is over. Null if there is nobody. */
export const settleAway = (room: any): any[] | null => {
  const grace = room.status === 'waiting' ? LOBBY_GRACE : PLAYING_GRACE;
  const late = room.players.filter((p: any) => p.isDisconnected && !p.gone && Date.now() - (p.disconnectedAt || 0) >= grace);
  return late.length ? giveUpOn(room, late) : null;
};

/** Moves the game on if whoever it is waiting for has run out of time. Null if nobody has. */
export const settleClock = (room: any): any[] | null => {
  if (!isTimed(room) || Date.now() < room.turnDeadline) return null;
  const active = room.players.filter((p: any) => !p.gone && !room.eliminated.includes(p.name));
  const miss = (late: any[]) => {
    late.forEach((p) => { p.missed = (p.missed || 0) + 1; });
    return { type: 'timeUp', players: late.map((p) => p.name) };
  };
  const end = (winner: string) => {
    const ending = finish(room, winner);
    return [updated(room), ending];
  };

  if (room.gameMode === 'elimination' || room.phase === 'setting') {
    const entered = room.phase === 'setting' ? room.secrets : room.roundGuesses;
    const notice = miss(active.filter((p: any) => !Object.prototype.hasOwnProperty.call(entered, p.name)));
    const settled = room.phase === 'setting' ? settleDuelSetup(room, true) : settleEliminationRound(room, true);
    if (settled) return [notice, ...settled];
    // Nobody entered anything, so nobody can be singled out: try again, but not forever
    if (active.every((p: any) => p.missed >= MAX_MISSED)) return [notice, ...end('No one')];
    startClock(room);
    return [notice, updated(room)];
  }

  if (!active.length) return end('No one');
  const holder = room.players[room.currentTurnIndex];
  if (!active.includes(holder)) {
    passTurn(room);
    return [updated(room)];
  }
  const notice = miss([holder]);
  if (holder.missed < MAX_MISSED) {
    passTurn(room);
    return [notice, updated(room)];
  }
  // With no rival left to play on, they have outlasted everyone
  return [notice, ...(active.length === 1 ? end(holder.name) : giveUpOn(room, [holder]))];
};

/** Puts a player back in their seat on a new connection, or on the same one if they were only idle. */
export const returnPlayer = (room: any, player: any, connectionId: string) => {
  // With nobody else to keep waiting no clock was kept, so don't hold the old one against anyone.
  // One that was running stands even if it has expired, or a refresh would dodge the miss.
  const untimed = room.status === 'playing' && !isTimed(room);
  if (room.hostId === player.connectionId) room.hostId = connectionId;
  player.connectionId = connectionId;
  player.isDisconnected = false;
  delete player.gone;
  delete player.disconnectedAt;
  ensureHost(room);
  if (room.status === 'playing' && room.gameMode !== 'elimination') ensureTurn(room);
  // A later deadline means a round's result is still showing, so keep what is left of that pause
  if (untimed) room.turnDeadline = Math.max(room.turnDeadline || 0, Date.now() + TURN_LIMIT);
};

/**
 * Resolves the elimination round if nobody still here has to guess, or time is up.
 * Mutates the room and returns the messages to broadcast, or null if still waiting.
 */
export const settleEliminationRound = (room: any, timeUp = false): any[] | null => {
  if (!room.eliminated) room.eliminated = [];
  if (!room.roundGuesses) room.roundGuesses = {};

  const active = room.players.filter((p: any) => !room.eliminated.includes(p.name));
  const guessers = active.filter((p: any) => hasGuessed(room, p.name));
  const missing = active.filter((p: any) => !hasGuessed(room, p.name));
  if (guessers.length === 0 || (!timeUp && missing.some((p: any) => !p.gone))) return null;

  const target = room.roundTarget;
  const guesses = guessers.map((p: any) => ({
    name: p.name,
    guess: room.roundGuesses[p.name],
    diff: Math.abs(room.roundGuesses[p.name] - target),
  }));
  const maxDiff = Math.max(...guesses.map((g: any) => g.diff));
  const furthest = guesses.filter((g: any) => g.diff === maxDiff).map((g: any) => g.name);

  // A lone guesser survives; if everyone is equally far, nobody who guessed goes out.
  const isTiebreaker = guessers.length > 1 && furthest.length === guessers.length;
  const absent = missing.map((p: any) => p.name);
  const eliminated = guessers.length === 1 || isTiebreaker ? absent : [...furthest, ...absent];
  room.eliminated.push(...eliminated);

  const remaining = room.players.filter((p: any) => !room.eliminated.includes(p.name));
  const finished = remaining.length <= 1;
  if (finished) {
    room.status = 'finished';
    room.winner = remaining.length === 1 ? remaining[0].name : 'No one';
  } else {
    room.roundTarget = randomTarget();
    startClock(room, REVEAL_PAUSE);
  }
  room.roundGuesses = {};

  const messages: any[] = [{
    type: 'roundEnded',
    room: getPublicRoom(room),
    roundResults: { target, guesses, eliminated, absent, isTiebreaker: isTiebreaker && !finished },
  }];
  if (finished) messages.push({ type: 'gameOver', winner: room.winner, delay: 5000, target });
  return messages;
};
