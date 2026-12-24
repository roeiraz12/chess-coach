import type { EngineLine } from '../../model/types';
import { botMove, chooseMove } from './bot';
import { BOT_LEVELS, BOT_LEVEL_ORDER } from './levels';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const cp = (value: number) => ({ kind: 'cp' as const, value });
const lines: EngineLine[] = [
  { uciMoves: ['e2e4'], eval: cp(40) },
  { uciMoves: ['d2d4'], eval: cp(30) }, // close
  { uciMoves: ['g1h3'], eval: cp(-300) }, // much worse
];
/** A random source that returns the given numbers in turn. */
const seq = (...xs: number[]) => {
  let i = 0;
  return () => xs[i++ % xs.length]!;
};

describe('the bot', () => {
  it('plays the best move when chance says so', () => {
    expect(chooseMove(BOT_LEVELS[4], START, lines, seq(0.99, 0.99))).toBe('e2e4');
  });

  it('plays a random legal move by chance at the low levels, never at level 8', () => {
    const move = chooseMove(BOT_LEVELS[1], START, lines, seq(0.1, 0.0));
    expect(move).toMatch(/^[a-h][1-8][a-h][1-8]$/);
    expect(chooseMove(BOT_LEVELS[8], START, lines, seq(0.0, 0.99))).toBe('e2e4');
  });

  it("a weaker move stays within the level's limit", () => {
    // Level 6 allows a 12-point drop: d4 yes, Nh3 (about 30 points worse) no.
    for (const r of [0.0, 0.5, 0.99])
      expect(chooseMove(BOT_LEVELS[6], START, lines, seq(0.99, 0.0, r))).toBe('d2d4');
    // Level 1 allows anything among the candidates.
    expect(chooseMove(BOT_LEVELS[1], START, lines, seq(0.99, 0.0, 0.99))).toBe('g1h3');
  });

  it("works for Black too (win% from the mover's side)", () => {
    const black = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const bl: EngineLine[] = [
      { uciMoves: ['e7e5'], eval: cp(30) },
      { uciMoves: ['c7c5'], eval: cp(40) },
      { uciMoves: ['g8h6'], eval: cp(400) },
    ];
    expect(chooseMove(BOT_LEVELS[6], black, bl, seq(0.99, 0.0, 0.99))).toBe('c7c5');
  });

  it('has no move when the game is over', () => {
    const mated = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
    expect(chooseMove(BOT_LEVELS[8], mated, [], seq(0.5))).toBeUndefined();
  });

  it('levels get stronger step by step', () => {
    const configs = BOT_LEVEL_ORDER.map((l) => BOT_LEVELS[l]);
    for (let i = 1; i < configs.length; i++) {
      expect(configs[i]!.nodes).toBeGreaterThan(configs[i - 1]!.nodes);
      expect(configs[i]!.randomMove).toBeLessThanOrEqual(configs[i - 1]!.randomMove);
      expect(configs[i]!.elo).toBeGreaterThan(configs[i - 1]!.elo);
    }
  });

  it("asks the engine in front of the queue, with the level's nodes and candidates", async () => {
    const analyse = vi.fn(() => Promise.resolve({ bestmove: 'e2e4', lines, depth: 5 }));
    expect(await botMove(START, 8, { analyse }, seq(0.99))).toBe('e2e4');
    expect(analyse).toHaveBeenCalledWith(
      START,
      expect.objectContaining({ nodes: 200_000, multiPv: 3, priority: 'foreground' }),
    );
  });
});
