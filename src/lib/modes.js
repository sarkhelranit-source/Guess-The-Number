// Ids and minimum players must match backend/src/lib/room.ts
export const MODES = [
  {
    id: 'trap',
    name: 'Silent Alarm',
    min: 2,
    summary: "Don't hit the number",
    rules: 'Take turns picking a number inside the open range. Every miss closes the range for everyone. Hit the hidden number and you set off the alarm, so you are out. Last one left wins.',
  },
  {
    id: 'duel',
    name: 'Vault Duel',
    min: 2,
    summary: 'Guard yours, crack theirs',
    rules: "Everyone hides a number in their own safe. On your turn, guess a rival's number. Only you see if it is higher or lower. If your safe is cracked, you are out. Last safe shut wins.",
  },
  {
    id: 'heist',
    name: 'Heist Crew',
    min: 1,
    summary: 'All together, three safes',
    rules: 'Work as a team to crack 3 safes with 18 shared guesses, taking turns. Hotter means closer, but not whether to go higher or lower.',
  },
  {
    id: 'elimination',
    name: 'Elimination',
    min: 2,
    summary: 'Furthest guess is out',
    rules: 'One blind guess each per round, with no hints. Whoever lands furthest from the number is out. Last one left wins.',
  },
];
export const DEFAULT_MODE = MODES[0].id;
export const modeById = (id) => MODES.find((m) => m.id === id) || MODES[0];
