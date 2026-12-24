export const MODES = [
  {
    id: 'race',
    name: 'Race',
    summary: 'Same number, all at once',
    rules: 'Everyone hunts the same number at the same time. Each try tells only you whether to go higher or lower. First to hit it wins.',
  },
  {
    id: 'proximity',
    name: 'Proximity',
    summary: 'Take turns, read the heat',
    rules: 'Take turns. Everyone sees each guess and how hot it was, from Freezing to Boiling. Piece the clues together before the others do.',
  },
  {
    id: 'elimination',
    name: 'Elimination',
    summary: 'Furthest guess is out',
    rules: 'One blind guess each per round, with no hints. Whoever lands furthest from the number is out. Last one left wins.',
  },
];
export const modeById = (id) => MODES.find((m) => m.id === id) || MODES[0];
