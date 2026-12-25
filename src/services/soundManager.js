/** Synthesized sound effects (Web Audio, no files), with a remembered mute switch. */

const MUTE_KEY = 'gtn_muted';
let audioCtx = null;
let muted = false;
try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch { /* storage blocked */ }
const listeners = new Set();

export const isMuted = () => muted;
export const subscribeMuted = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export function setMuted(next) {
  muted = next;
  try { localStorage.setItem(MUTE_KEY, next ? '1' : '0'); } catch { /* storage blocked */ }
  listeners.forEach((fn) => fn());
}

function context() {
  audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

/** One pitched blip. `at` delays it, in seconds. */
function tone({ type = 'sine', from, to = from, length = 0.1, volume = 0.1, at = 0 }) {
  if (muted) return;
  try {
    const ctx = context();
    const start = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + length);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, start + length);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + length);
  } catch { /* audio unavailable */ }
}

/** Filtered noise: metal sliding and scraping. */
function scrape({ length, frequency, volume, at = 0 }) {
  if (muted) return;
  try {
    const ctx = context();
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    source.buffer = buffer;
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    gain.gain.value = volume;
    source.connect(filter).connect(gain).connect(ctx.destination);
    source.start(ctx.currentTime + at);
  } catch { /* audio unavailable */ }
}

export const playClick = () => tone({ type: 'triangle', from: 420, to: 260, length: 0.05, volume: 0.12 });

let lastDialTick = 0;
export function playDialTick() {
  const now = performance.now();
  if (now - lastDialTick < 28) return;
  lastDialTick = now;
  tone({ type: 'square', from: 1900, to: 1200, length: 0.014, volume: 0.035 });
}

export const playGuessSubmit = () => {
  tone({ type: 'triangle', from: 180, to: 90, length: 0.12, volume: 0.2 });
  scrape({ length: 0.09, frequency: 1400, volume: 0.12 });
};
export const playHigher = () => { tone({ from: 392, length: 0.1 }); tone({ from: 587, length: 0.16, at: 0.1 }); };
export const playLower = () => { tone({ from: 392, length: 0.1 }); tone({ from: 262, length: 0.16, at: 0.1 }); };
const HEAT_PITCH = { freezing: 196, cold: 262, warm: 349, hot: 466, boiling: 622 };
export const playHeat = (heat) => {
  const pitch = HEAT_PITCH[heat] || 262;
  tone({ type: 'triangle', from: pitch, length: 0.12, volume: 0.14 });
  tone({ type: 'triangle', from: pitch * 1.5, length: 0.2, at: 0.09 });
};
export const playBolt = () => {
  scrape({ length: 0.12, frequency: 900, volume: 0.2 });
  tone({ type: 'triangle', from: 140, to: 70, length: 0.12, volume: 0.25, at: 0.1 });
};
export const playAlarm = () => [0, 0.22, 0.44].forEach((at) => tone({ type: 'sawtooth', from: 620, to: 440, length: 0.18, volume: 0.06, at }));
export const playDoor = () => {
  scrape({ length: 0.9, frequency: 320, volume: 0.35 });
  tone({ type: 'triangle', from: 90, to: 45, length: 0.7, volume: 0.25 });
};
export const playVictory = () => [523, 659, 784, 1047].forEach((from, i) => tone({ from, length: 0.28, volume: 0.12, at: i * 0.12 }));
export const playError = () => tone({ type: 'square', from: 150, to: 100, length: 0.15, volume: 0.08 });
export const playJoin = () => tone({ from: 300, to: 700, length: 0.25, volume: 0.08 });
export const playPop = () => tone({ from: 500, to: 900, length: 0.07, volume: 0.06 });
