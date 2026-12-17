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

  it("gives back Lichess's inaccuracy / mistake / blunder counts on its own evals", () => {
    // 58 of 60: the two left over are drops of 5.02 and 5.24 against the line at 5 (rounding).
    let match = 0;
    let total = 0;
    for (const game of golden.games) {
      const evals = [{ kind: 'cp', value: 15 } as Eval, ...(game.evals as Eval[])];
      const wins = whiteWinPcts(game.evals as Eval[]);
      const at = (i: number) => pos(wins[i]!, { eval: evals[i]!, bestUci: null });
      const counts = {
        white: { inaccuracy: 0, mistake: 0, blunder: 0 },
        black: { inaccuracy: 0, mistake: 0, blunder: 0 },
      };
      for (let i = 0; i + 1 < evals.length; i++) {
        const mover = i % 2 === 0 ? 'white' : 'black';
        const c = gradeMove({
          mover,
          before: at(i),
          after: at(i + 1),
          playedUci: '',
          isBook: false,
        }).classification;
        if (c === 'inaccuracy' || c === 'mistake' || c === 'blunder') counts[mover][c]++;
      }
      for (const side of ['white', 'black'] as const) {
        for (const k of ['inaccuracy', 'mistake', 'blunder'] as const) {
          total++;
          if (counts[side][k] === game.counts[side][k]) match++;
        }
      }
    }
    expect(total).toBe(60);
    expect(match).toBeGreaterThanOrEqual(58);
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
    // ★ only for the engine's own move: a near-equal other move is excellent.
    expect(grade(50, 49.5).classification).toBe('excellent');
    expect(grade(50, 50).classification).toBe('excellent');
    expect(grade(50, 48).classification).toBe('excellent');
    expect(grade(50, 46).classification).toBe('good');
    expect(grade(50, 50 - GRADE.inaccuracy).classification).toBe('inaccuracy');
    expect(grade(50, 50 - GRADE.mistake).classification).toBe('mistake');
    expect(grade(50, 50 - GRADE.blunder).classification).toBe('blunder');
    expect(grade(50, 40).drop).toBe(10);
  });

  it("grades the engine's own move by the drop too, like Lichess", () => {
    // Evals from separate searches can disagree; Lichess grades by the drop all the same, and
    // so do we now (owner's decision: only depth and the net should make a difference).
    expect(grade(99, 80, { played: 'e2e4' }).classification).toBe('blunder');
    expect(grade(50, 49, { played: 'e2e4' }).classification).toBe('best');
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
    // A missed win is a mark on top of the grade, which stays a mistake or blunder (as Lichess).
    expect(grade(90, 55)).toMatchObject({ classification: 'blunder', isMissedWin: true });
    expect(grade(85, 60)).toMatchObject({ classification: 'blunder', isMissedWin: true });
    expect(grade(82, 70)).toMatchObject({ classification: 'mistake', isMissedWin: false });
    expect(grade(90, 75).isMissedWin).toBe(false); // still winning: not missed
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

describe('mate rules (as Lichess describes them)', () => {
  const at = (ev: Eval, whiteWinPct = winPct(ev)) => pos(whiteWinPct, { eval: ev });
  const cp = (value: number) => ({ kind: 'cp' as const, value });
  const mate = (value: number) => ({ kind: 'mate' as const, value });
  const g = (before: PositionEval, after: PositionEval, mover: 'white' | 'black' = 'white') =>
    gradeMove({ mover, before, after, playedUci: 'd2d4', isBook: false }).classification;

  it('allowing a forced mate is a blunder, less when the mover was lost already', () => {
    expect(g(at(cp(50)), at(mate(-3)))).toBe('blunder');
    expect(g(at(cp(-800)), at(mate(-3)))).toBe('mistake');
    expect(g(at(cp(-1200)), at(mate(-3)))).toBe('inaccuracy');
    expect(g(at(cp(-50)), at(mate(3)), 'black')).toBe('blunder'); // Black allowed White's mate
  });

  it('letting a forced mate go is a blunder, less when still winning big', () => {
    expect(g(at(mate(4)), at(cp(300)))).toBe('blunder');
    expect(g(at(mate(4)), at(cp(800)))).toBe('mistake');
    expect(g(at(mate(4)), at(cp(1500)))).toBe('inaccuracy');
    expect(g(at(mate(4)), at(mate(-2)))).toBe('blunder');
  });

  it('a mate kept or delayed, or one still coming against the mover, is no error', () => {
    expect(g(at(mate(2)), at(mate(5)))).not.toMatch(/inaccuracy|mistake|blunder/);
    expect(g(at(mate(-2)), at(mate(-1)))).not.toMatch(/inaccuracy|mistake|blunder/);
    expect(g(at(mate(-5)), at(cp(-900)))).not.toMatch(/inaccuracy|mistake|blunder/);
    // A mate on the board: the stored win% says who won.
    expect(g(at(mate(1)), at(mate(0), 100))).not.toMatch(/inaccuracy|mistake|blunder/);
  });
});
