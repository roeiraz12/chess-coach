import golden from '../../../fixtures/lichess-golden.json';
import type { Eval, PositionEval } from '../../model/types';
import { winPct } from '../engine/uci';
import { gameAccuracy, gradeMove, GRADE, moveAccuracy } from './grade';

/**
 * White's win% after each move of a golden game. Lichess writes "mate 0" for the mated
 * position: the side to move there lost (index i = after move i + 1).
 */
function whiteWinPcts(evals: Eval[]): number[] {
  const after = evals.map((ev, i) => {
    if (ev.kind === 'mate' && ev.value === 0) return i % 2 === 0 ? 100 : 0; // White moved last
    return winPct(ev);
  });
  return [winPct({ kind: 'cp', value: 15 }), ...after];
}

describe('Lichess-style accuracy', () => {
  it('matches the score Lichess shows, within 1 point, on its own evals (golden games)', () => {
    for (const game of golden.games) {
      const ours = gameAccuracy(whiteWinPcts(game.evals as Eval[]));
      expect(Math.abs(ours.white! - game.accuracy.white), `${game.id} white`).toBeLessThanOrEqual(
        1,
      );
      expect(Math.abs(ours.black! - game.accuracy.black), `${game.id} black`).toBeLessThanOrEqual(
        1,
      );
    }
    expect(golden.games.length).toBeGreaterThanOrEqual(10);
  });

  it('gives a move 100 when it loses nothing, and less the more it loses', () => {
    expect(moveAccuracy(60, 60)).toBe(100);
    expect(moveAccuracy(60, 70)).toBe(100);
    expect(moveAccuracy(60, 55)).toBeGreaterThan(moveAccuracy(60, 40));
    expect(moveAccuracy(100, 0)).toBe(0);
  });

  it('has no score for a side that made no move', () => {
    expect(gameAccuracy([50])).toEqual({});
    expect(gameAccuracy([50, 52])).toEqual({ white: 100, black: undefined });
  });
});

const pos = (whiteWinPct: number, extra: Partial<PositionEval> = {}): PositionEval => ({
  ply: 0,
  bestUci: 'e2e4',
  lineUci: ['e2e4'],
  eval: { kind: 'cp', value: 0 },
  winPct: whiteWinPct,
  depth: 10,
  ...extra,
});

const grade = (before: number, after: number, extra: { played?: string; book?: boolean } = {}) =>
  gradeMove({
    mover: 'white',
    before: pos(before),
    after: pos(after),
    playedUci: extra.played ?? 'd2d4',
    isBook: extra.book ?? false,
  });

describe('move grades', () => {
  it('grades by how much of the mover’s win% the move gave away', () => {
    expect(grade(50, 50, { played: 'e2e4' }).classification).toBe('best');
    expect(grade(50, 49.5).classification).toBe('best');
    expect(grade(50, 48).classification).toBe('excellent');
    expect(grade(50, 46).classification).toBe('good');
    expect(grade(50, 50 - GRADE.inaccuracy).classification).toBe('inaccuracy');
    expect(grade(50, 50 - GRADE.mistake).classification).toBe('mistake');
    expect(grade(50, 50 - GRADE.blunder).classification).toBe('blunder');
    expect(grade(50, 40).drop).toBe(10);
  });

  it("never grades the engine's own move as a mistake, even when the evals disagree", () => {
    // Seen at the fast level: +11.8 before, +3.2 after the engine's move (separate searches).
    const g = grade(99, 85, { played: 'e2e4' });
    expect(g.classification).toBe('best');
    expect(g.drop).toBe(14); // the drop is still reported, and still costs accuracy
    expect(grade(99, 50, { played: 'e2e4' }).classification).toBe('best'); // not a missed win
  });

  it('works from Black’s side too', () => {
    const g = gradeMove({
      mover: 'black',
      before: pos(50),
      after: pos(70),
      playedUci: 'e7e5',
      isBook: false,
    });
    expect(g.classification).toBe('blunder'); // White's 50 → 70 is Black's 50 → 30
  });

  it('a book move is book, and a winning position thrown away is a missed win', () => {
    expect(grade(50, 30, { book: true }).classification).toBe('book');
    expect(grade(90, 55).classification).toBe('missed-win');
    expect(grade(90, 75).classification).toBe('blunder'); // still winning: not missed
  });

  it('finds the only move from the pass-2 lines', () => {
    const lines = (...cps: number[]) =>
      cps.map((value) => ({ uciMoves: ['e2e4'], eval: { kind: 'cp' as const, value } }));
    const only = (cps: number[], played = 'e2e4') =>
      gradeMove({
        mover: 'white',
        before: pos(50, { lines: lines(...cps) }),
        after: pos(50),
        playedUci: played,
        isBook: false,
      }).isOnlyMove;
    expect(only([0, -300, -400])).toBe(true); // every other move loses a lot
    expect(only([0, -20, -400])).toBe(false); // a second good move exists
    expect(only([0, -300], 'd2d4')).toBe(false); // not the move played
    expect(
      gradeMove({
        mover: 'white',
        before: pos(50),
        after: pos(50),
        playedUci: 'e2e4',
        isBook: false,
      }).isOnlyMove,
    ).toBe(false);
  });
});
