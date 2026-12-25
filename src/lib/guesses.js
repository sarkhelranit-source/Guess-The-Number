// Keep the ranges in step with heatFor in backend/src/lib/room.ts
export const HEATS = {
  freezing: { word: 'Freezing', range: '51+', color: '#5C93B8' },
  cold: { word: 'Cold', range: '31–50', color: '#9CC3CF' },
  warm: { word: 'Warm', range: '16–30', color: '#F0C75E' },
  hot: { word: 'Hot', range: '6–15', color: '#EE8434' },
  boiling: { word: 'Boiling', range: '1–5', color: '#E8452B' },
};

/** Adds a digit to the number being typed, starting over when it can't be extended. */
export function typeDigit(value, digit, fresh) {
  const next = fresh || value === null ? digit : value * 10 + digit;
  if (next >= 1 && next <= 100) return next;
  return digit >= 1 ? digit : value;
}
