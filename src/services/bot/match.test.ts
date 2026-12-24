import { playMatch, seeded } from './match';

describe('bot against bot', () => {
  it('a seeded random source repeats', () => {
    const a = seeded(7);
    const b = seeded(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it('plays the given number of moves and counts the material', async () => {
    // An engine with no candidates: every move is a random legal one.
    const engine = { analyse: () => Promise.resolve({ bestmove: '', lines: [], depth: 0 }) };
    const r = await playMatch({ white: 1, black: 8, plies: 10, engine, random: seeded(1) });
    expect(r.moves.length).toBeLessThanOrEqual(10);
    expect(Number.isFinite(r.whiteBalance)).toBe(true);
  });
});
