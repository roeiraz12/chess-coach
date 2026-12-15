import type { BadgeKind } from '../GradeBadge/badges';
import { keyRows, otherRows, type SideSummary } from './sides';

const side = (counts: Partial<Record<BadgeKind, number>>): SideSummary => ({
  counts: {
    book: 0,
    best: 0,
    'only-move': 0,
    excellent: 0,
    good: 0,
    inaccuracy: 0,
    mistake: 0,
    blunder: 0,
    'missed-win': 0,
    ...counts,
  },
});

describe('summary rows', () => {
  it('always shows best moves; the others only when a side had one', () => {
    expect(keyRows(side({ best: 9, good: 3 }), side({ best: 4 }))).toEqual([
      { kind: 'best', mine: 9, theirs: 4 },
    ]);
  });

  it('shows an only move in its own row, apart from best moves', () => {
    const rows = keyRows(side({ best: 9, 'only-move': 2 }), side({ best: 4, blunder: 1 }));
    expect(rows).toEqual([
      { kind: 'best', mine: 9, theirs: 4 },
      { kind: 'only-move', mine: 2, theirs: 0 },
      { kind: 'blunder', mine: 0, theirs: 1 },
    ]);
  });

  it('lists the other grades either side played, in order, without the key ones', () => {
    const mine = side({ book: 4, best: 9, good: 2, mistake: 1 });
    const theirs = side({ book: 4, best: 5, inaccuracy: 3, blunder: 1 });
    expect(otherRows(mine, theirs).map((r) => [r.kind, r.mine, r.theirs])).toEqual([
      ['book', 4, 4],
      ['good', 2, 0],
      ['inaccuracy', 0, 3],
      ['mistake', 1, 0],
    ]);
  });
});
