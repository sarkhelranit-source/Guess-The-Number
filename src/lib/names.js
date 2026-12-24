/** The server's own name rule (letters, digits, spaces, 15 max), applied while typing. */
export const MAX_NAME = 15;
export const cleanName = (text) =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9 ]/g, '').replace(/^ +/, '').slice(0, MAX_NAME);
export const cleanCode = (text) => text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
