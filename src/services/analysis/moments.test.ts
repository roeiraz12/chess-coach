import type { Classification } from '../../model/types';
import { goodMoments, keyMoments } from './moments';

/** A move with White's win% before and after it; odd plies are White's. */
const m = (
  ply: number,
  before: number,
  after: number,
  extra: { user?: boolean; c?: Classification; only?: boolean } = {},
) => ({
  ply,
  isUserMove: extra.user ?? true,
  winPctBefore: before,
  winPctAfter: after,
  classification: extra.c ?? 'good',
  isOnlyMove: extra.only ?? false,
});

describe('key moments', () => {
  it("are the user's costliest moves, biggest first, at most 5, each at least 5 points", () => {
    const moves = [
      m(1, 50, 30), // White −20
      m(3, 50, 46), // −4: too small
      m(5, 60, 50), // −10
      m(7, 70, 64), // −6
      m(9, 80, 72), // −8
      m(11, 90, 83), // −7
      m(13, 50, 44), // −6
      m(2, 50, 90, { user: false }), // the opponent's move: never
    ];
    expect(keyMoments(moves)).toEqual([1, 5, 9, 11, 7]);
  });

  it("measure the drop from the mover's side (Black's move raising White's win%)", () => {
    expect(keyMoments([m(2, 50, 70)])).toEqual([2]);
    expect(keyMoments([m(2, 50, 30)])).toEqual([]);
  });
});

describe('good moments', () => {
  it('are only moves, and best / excellent moves found when below 20%', () => {
    const moves = [
      m(1, 50, 50, { c: 'best', only: true }), // only move: always
      m(3, 15, 16, { c: 'best' }), // White at 15%: a good move in a hard position
      m(5, 15, 15, { c: 'excellent' }),
      m(7, 15, 12, { c: 'good' }), // only good: not
      m(9, 30, 30, { c: 'best' }), // 30%: not hard enough
      m(11, 15, 15, { c: 'best', user: false }),
      m(2, 85, 84, { c: 'best' }), // Black at 15%
    ];
    expect(goodMoments(moves)).toEqual([1, 2, 3, 5]); // in game order
  });

  it('keeps at most 5: the ones whose win% changed best for the user', () => {
    // Seven good moves at 15%; the changes are −3, +4, 0, −1, +2, −2, +1 points.
    const changes = [-3, 4, 0, -1, 2, -2, 1];
    const moves = changes.map((c, i) => m(1 + 2 * i, 15, 15 + c, { c: 'best' }));
    expect(goodMoments(moves)).toEqual([3, 5, 7, 9, 13]); // +4, 0, −1, +2, +1
  });
});
