import type { SoundKind } from './soundKind';

/**
 * Board sounds, synthesized with the Web Audio API (ADR-0012): no audio files, nothing copied.
 * A piece is a short, bright click (tick): a band of noise plus a triangle dropping in pitch.
 * Everything fails silently: no Web Audio (old browsers, jsdom) means no sound.
 */

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;

/** The AudioContext, created lazily: browsers block audio until the first user gesture. */
function context(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
    // 50ms of white noise, shared by every click.
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.05), ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  } catch {
    ctx = null;
  }
  return ctx;
}

/** Called on a user gesture: creates or wakes the AudioContext, so later sounds can play. */
export function unlockSound(): void {
  const c = context();
  if (c?.state === 'suspended') void c.resume().catch(() => undefined);
}

/**
 * A piece set down (owner's feedback, second round: sharper, less muffled). A bright, short
 * click: a band of noise around `bright` Hz for the contact, over a triangle "body" that drops
 * from `freq` by a third in 20ms. No low-pass: the edge is the point.
 */
function tick(
  c: AudioContext,
  at: number,
  freq: number,
  gain: number,
  bright = 4200,
  length = 0.05,
) {
  const t0 = c.currentTime + at;
  if (noise) {
    const src = c.createBufferSource();
    src.buffer = noise;
    const band = c.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = bright;
    band.Q.value = 1.5;
    const tap = c.createGain();
    tap.gain.setValueAtTime(gain, t0);
    tap.gain.exponentialRampToValueAtTime(0.001, t0 + 0.018);
    src.connect(band).connect(tap).connect(c.destination);
    src.start(t0);
    src.stop(t0 + 0.025);
  }
  const osc = c.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, t0);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.66, t0 + 0.02);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain * 0.7, t0 + 0.002);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + length);
  osc.connect(g).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + length + 0.02);
}

/** A short tone that fades out over `length` seconds. */
function tone(
  c: AudioContext,
  t0: number,
  freq: number,
  length: number,
  gain: number,
  type: OscillatorType,
) {
  const osc = c.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.005);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + length);
  osc.connect(g).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + length + 0.02);
}

/** Plays one board sound. Soft by design: the loudest peak is well under full scale. */
export function playSound(kind: SoundKind): void {
  try {
    const c = context();
    if (!c) return;
    if (c.state === 'suspended') void c.resume().catch(() => undefined);
    switch (kind) {
      case 'move':
        tick(c, 0, 900, 0.45);
        break;
      case 'capture':
        // A sharper crack, lower body, and a second click: a piece taken off the board.
        tick(c, 0, 650, 0.6, 2800, 0.07);
        tick(c, 0.04, 1000, 0.35, 5000);
        break;
      case 'castle':
        // King and rook: two quick clicks.
        tick(c, 0, 900, 0.4);
        tick(c, 0.08, 800, 0.4);
        break;
      case 'check':
        tick(c, 0, 950, 0.45);
        tone(c, c.currentTime + 0.025, 1568, 0.16, 0.08, 'triangle');
        break;
      case 'promote':
        tick(c, 0, 900, 0.4);
        tone(c, c.currentTime + 0.04, 1047, 0.1, 0.07, 'triangle');
        tone(c, c.currentTime + 0.1, 1319, 0.1, 0.07, 'triangle');
        tone(c, c.currentTime + 0.16, 1568, 0.16, 0.07, 'triangle');
        break;
      case 'mate':
        // The end of the game: a strong click and a clear, falling two-note close.
        tick(c, 0, 800, 0.6, 3500, 0.08);
        tone(c, c.currentTime + 0.06, 880, 0.45, 0.09, 'triangle');
        tone(c, c.currentTime + 0.26, 659, 0.65, 0.09, 'triangle');
        break;
    }
  } catch {
    // No sound is never an error.
  }
}
