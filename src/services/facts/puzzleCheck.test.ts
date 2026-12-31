import sample from '../../../fixtures/lichess-puzzles.json';
import { recallByTheme, recognizes, type Puzzle } from './puzzleCheck';

/**
 * The bar for each theme (spec A4: "the tags pass the Lichess puzzle set at the bar set").
 * Measured on the sample (2026-12-30): fork 99%, pin 72%, skewer 94%, discovered attack 82%,
 * back-rank mate 100%, undefended piece 100%, mate in one 100%. The bars sit a little under, to
 * catch a step back. Pin is lower: many "pin" puzzles win by a quiet follow-up we do not tag.
 */
const BAR: Record<string, number> = {
  fork: 0.95,
  pin: 0.65,
  skewer: 0.9,
  discoveredAttack: 0.75,
  backRankMate: 0.95,
  hangingPiece: 0.95,
  mateIn1: 0.95,
};

describe('tactical tags against Lichess puzzles (spec A4)', () => {
  const recall = recallByTheme(sample.puzzles as Puzzle[]);
  for (const [theme, bar] of Object.entries(BAR)) {
    it(`recognizes "${theme}" in at least ${bar * 100}% of its puzzles`, () => {
      const { found, of } = recall[theme]!;
      expect(of).toBeGreaterThanOrEqual(60);
      expect(found / of).toBeGreaterThanOrEqual(bar);
    });
  }

  it('does not see a pin everywhere: rarely in puzzles that are not about one', () => {
    // Measured: 9 of 352 (3%); it was 60 when a pawn in front of any bigger piece counted.
    const others = (sample.puzzles as Puzzle[]).filter((p) => !p.themes.includes('pin'));
    const tagged = others.filter((p) => recognizes(p, 'pin'));
    expect(tagged.length / others.length).toBeLessThanOrEqual(0.05);
  });
});
