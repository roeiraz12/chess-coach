import type { SoundKind } from './soundKind';

/**
 * Board sounds, synthesized with the Web Audio API (ADR-0012): no audio files, nothing copied.
 * A piece is a short "tok" (knock): a sine dropping in pitch plus a brief tap of noise.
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
    // 50ms of white noise, shared by every knock.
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
 * A piece set down on wood (owner's feedback: a softer, rounder sound than the first click).
 * A "tok": a sine that drops fast in pitch, warmed by a low-pass, plus a 6ms tap of filtered
 * noise for the moment of contact. `freq` is the pitch, `gain` the loudness.
 */
function knock(c: AudioContext, at: number, freq: number, gain: number, length = 0.09) {
  const t0 = c.currentTime + at;
  const osc = c.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, t0);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.45, t0 + 0.035);
  const warm = c.createBiquadFilter();
  warm.type = 'lowpass';
  warm.frequency.value = 1800;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.003);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + length);
  osc.connect(warm).connect(g).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + length + 0.02);

  if (noise) {
    const src = c.createBufferSource();
    src.buffer = noise;
    const high = c.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 2500;
    const tap = c.createGain();
    tap.gain.setValueAtTime(gain * 0.35, t0);
    tap.gain.exponentialRampToValueAtTime(0.001, t0 + 0.006);
    src.connect(high).connect(tap).connect(c.destination);
    src.start(t0);
    src.stop(t0 + 0.01);
  }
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
        knock(c, 0, 520, 0.5);
        break;
      case 'capture':
        // A piece knocked off, then the capturing piece set down: lower and fuller.
        knock(c, 0, 380, 0.55, 0.11);
        knock(c, 0.05, 300, 0.45, 0.12);
        break;
      case 'castle':
        // King and rook: two light toks.
        knock(c, 0, 520, 0.4);
        knock(c, 0.11, 470, 0.4);
        break;
      case 'check':
        knock(c, 0, 560, 0.5);
        tone(c, c.currentTime + 0.03, 1320, 0.18, 0.06, 'sine');
        break;
      case 'promote':
        knock(c, 0, 520, 0.45);
        tone(c, c.currentTime + 0.05, 784, 0.12, 0.06, 'sine');
        tone(c, c.currentTime + 0.13, 1047, 0.18, 0.06, 'sine');
        break;
      case 'mate':
        // The end of the game: a full tok and a soft, falling two-note close.
        knock(c, 0, 420, 0.6, 0.12);
        tone(c, c.currentTime + 0.08, 523, 0.6, 0.08, 'sine');
        tone(c, c.currentTime + 0.3, 392, 0.8, 0.08, 'sine');
        break;
    }
  } catch {
    // No sound is never an error.
  }
}
