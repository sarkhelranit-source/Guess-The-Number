/** Room rules shared by the game-logic and connect/disconnect handlers. */

export const GAME_MODES = ['race', 'proximity', 'elimination'];
export const REACTIONS = ['laugh', 'wow', 'fire', 'cold', 'clap'];

export const randomTarget = () => Math.floor(Math.random() * 100) + 1;

const hasGuessed = (room: any, name: string) =>
  Object.prototype.hasOwnProperty.call(room.roundGuesses || {}, name);

/** Strips secrets (ids, targets, round guesses) before a room is sent to clients. */
export const getPublicRoom = (room: any) => {
  if (!room) return room;
  const { hostId, roundTarget, roundGuesses, ...publicRoom } = room;
  const hostPlayer = room.players?.find((p: any) => p.connectionId === hostId);
  publicRoom.hostName = hostPlayer ? hostPlayer.name : (room.players?.[0]?.name || '');
  // Names only: who has locked in is public, what they guessed is not.
  publicRoom.lockedPlayers = Object.keys(roundGuesses || {});
  // Once the game is over the number is public, so a reconnecting player can see it.
  if (room.status === 'finished') publicRoom.target = roundTarget ?? room.players?.[0]?.target;
  if (room.players) {
    publicRoom.players = room.players.map((p: any) => {
      const { connectionId, sessionId, target, lastGuessedAt, ...publicPlayer } = p;
      return publicPlayer;
    });
  }
  return publicRoom;
};

export const heatFor = (diff: number) => {
  if (diff <= 5) return { heat: 'boiling', label: '🌋 Boiling!' };
  if (diff <= 15) return { heat: 'hot', label: '🔥 Hot!' };
  if (diff <= 30) return { heat: 'warm', label: '☀️ Warm!' };
  if (diff <= 50) return { heat: 'cold', label: '🧊 Cold!' };
  return { heat: 'freezing', label: '❄️ Freezing!' };
};

/** Index of the next connected player after `from`, wrapping around. */
export const nextTurnIndex = (players: any[], from: number) => {
  for (let step = 1; step <= players.length; step++) {
    const index = (from + step) % players.length;
    if (!players[index].isDisconnected) return index;
  }
  return (from + 1) % players.length;
};

/**
 * Resolves the elimination round if nobody connected still has to guess.
 * Mutates the room and returns the messages to broadcast, or null if still waiting.
 */
export const settleEliminationRound = (room: any): any[] | null => {
  if (!room.eliminated) room.eliminated = [];
  if (!room.roundGuesses) room.roundGuesses = {};

  const active = room.players.filter((p: any) => !room.eliminated.includes(p.name));
  const guessers = active.filter((p: any) => hasGuessed(room, p.name));
  const missing = active.filter((p: any) => !hasGuessed(room, p.name));
  if (guessers.length === 0 || missing.some((p: any) => !p.isDisconnected)) return null;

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
