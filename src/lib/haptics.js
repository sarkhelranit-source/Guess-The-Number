/** Vibration where the device supports it (Android); silently nothing elsewhere. */
const PATTERNS = { tick: 4, tap: 10, lock: [12, 40, 24], hint: 25, alarm: [60, 50, 60, 50, 120], win: [30, 60, 30, 60, 160] };
let lastTick = 0;

export function buzz(name) {
  if (typeof navigator === 'undefined' || !navigator.vibrate) return;
  if (name === 'tick') {
    const now = performance.now();
    if (now - lastTick < 40) return;
    lastTick = now;
  }
  try { navigator.vibrate(PATTERNS[name]); } catch { /* blocked until first tap */ }
}
