import type { SoundKind } from './soundKind';

/**
 * Board sounds, synthesized with the Web Audio API (ADR-0012): no audio files, nothing copied.
 * A "wood" click is a short burst of filtered noise over a low, fast-fading thump.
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

/** A wooden click at `at` seconds from now: `pitch` colors the noise, `thump` is the body. */
function click(c: AudioContext, at: number, pitch: number, thump: number, gain: number) {
  const t0 = c.currentTime + at;
  if (noise) {
    const src = c.createBufferSource();
    src.buffer = noise;
    const band = c.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = pitch;
    band.Q.value = 4;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.04);
    src.connect(band).connect(g).connect(c.destination);
    src.start(t0);
    src.stop(t0 + 0.05);
  }
  tone(c, t0, thump, 0.08, gain * 0.8, 'sine');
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
        click(c, 0, 1800, 180, 0.35);
        break;
      case 'capture':
        // Harder and lower, with a second knock: a piece taken off the board.
        click(c, 0, 1200, 140, 0.45);
        click(c, 0.045, 2200, 110, 0.25);
        break;
      case 'castle':
        // Two pieces: two clicks in a row.
        click(c, 0, 1800, 180, 0.3);
        click(c, 0.09, 1600, 160, 0.3);
        break;
      case 'check':
        click(c, 0, 2000, 190, 0.3);
        tone(c, c.currentTime + 0.02, 880, 0.14, 0.12, 'triangle');
        break;
      case 'promote':
        click(c, 0, 1800, 180, 0.3);
        tone(c, c.currentTime + 0.03, 660, 0.1, 0.1, 'triangle');
        tone(c, c.currentTime + 0.1, 990, 0.14, 0.1, 'triangle');
        break;
      case 'mate':
        // The end of the game: a click and a longer, falling two-note tone.
        click(c, 0, 1400, 150, 0.4);
        tone(c, c.currentTime + 0.05, 523, 0.5, 0.12, 'sine');
        tone(c, c.currentTime + 0.25, 392, 0.7, 0.12, 'sine');
        break;
    }
  } catch {
    // No sound is never an error.
  }
}
