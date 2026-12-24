export const HEATS = {
  freezing: { word: 'Freezing', note: '51 or more away', color: '#5C93B8' },
  cold: { word: 'Cold', note: 'within 50', color: '#9CC3CF' },
  warm: { word: 'Warm', note: 'within 30', color: '#F0C75E' },
  hot: { word: 'Hot', note: 'within 15', color: '#EE8434' },
  boiling: { word: 'Boiling', note: 'within 5', color: '#E8452B' },
};

/** What Higher/Lower hints leave open. Entries: { guess, hint: 'higher' | 'lower' } */
export function openRange(log) {
  let lo = 1;
  let hi = 100;
  for (const { guess, hint } of log) {
    if (hint === 'higher') lo = Math.max(lo, guess + 1);
    if (hint === 'lower') hi = Math.min(hi, guess - 1);
  }
  return { lo, hi };
}

/** Feed message → { name, guess, heat }. Older servers only send the text. */
export function readMessage({ nickname, message = '', guess, heat }) {
  return {
    name: nickname,
    guess: guess ?? Number(message.match(/\d+/)?.[0]),
    heat: heat ?? Object.keys(HEATS).find((h) => message.toLowerCase().includes(h)) ?? 'cold',
  };
}

const FEED_CAP = 20; // the server keeps only the latest 20 messages

/** Folds the server's feed (newest first, capped) into the full oldest-first log. */
export function mergeFeed(log, messages = []) {
  const feed = messages.map(readMessage).reverse();
  if (feed.length < FEED_CAP || log.length < FEED_CAP) return feed;
  if (JSON.stringify(log.slice(-FEED_CAP)) === JSON.stringify(feed)) return log;
  return [...log, feed[feed.length - 1]];
}

/** Adds a digit to the number being typed, starting over when it can't be extended. */
export function typeDigit(value, digit, fresh) {
  const next = fresh || value === null ? digit : value * 10 + digit;
  if (next >= 1 && next <= 100) return next;
  return digit >= 1 ? digit : value;
}
