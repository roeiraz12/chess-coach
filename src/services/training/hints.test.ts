import type { PositionEval } from '../../model/types';
import { winPct } from '../engine/uci';
import { hintsFor } from './hints';

const at = (bestUci: string, extra: Partial<PositionEval> = {}): PositionEval => ({
  ply: 0,
  bestUci,
  lineUci: [bestUci],
  eval: { kind: 'cp', value: 300 },
  winPct: winPct({ kind: 'cp', value: 300 }),
  depth: 10,
  ...extra,
});
const text = (line: (string | { token: string })[]) =>
  line.map((p) => (typeof p === 'string' ? p : p.token)).join('');

describe('graded hints', () => {
  it('names the tactic, then the piece, then the square', () => {
    const h = hintsFor('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', at('b5c7'))!;
    expect(text(h.idea)).toBe('יש כאן מזלג.');
    expect(text(h.piece.line)).toBe('הכלי: הפרש ב-b5.');
    expect(text(h.target.line)).toBe('לאן: c7.');
  });

  it('says there is a mate when the eval says so', () => {
    const h = hintsFor(
      '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1',
      at('a1a8', { eval: { kind: 'mate', value: 1 } }),
    )!;
    expect(text(h.idea)).toBe('יש כאן מט במסע אחד.');
  });

  it("points at the opponent's threat when the move is a defence", () => {
    // Black to move; White threatens Ra8#. The best move makes room for the king.
    const h = hintsFor(
      '6k1/5ppp/8/8/8/8/8/R5K1 b - - 0 1',
      at('h7h6', { eval: { kind: 'cp', value: 0 } }),
    )!;
    expect(text(h.idea)).toBe('ליריב יש איום מט. צריך לעצור אותו.');
  });
});
