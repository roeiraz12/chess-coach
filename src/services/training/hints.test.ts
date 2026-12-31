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
    expect(text(h.idea)).toBe('יש כאן מזלג. אפשר לתקוף יחד את הצריח ב-a8 ואת המלך ב-e8.');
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

describe('the first hint says what matters most', () => {
  it('a free piece comes before the pin that taking it makes', () => {
    const h = hintsFor('4k3/3n4/8/1q6/8/3B4/8/4K3 w - - 0 1', at('d3b5'))!;
    expect(text(h.idea)).toBe('אפשר לקחת כלי לא מוגן.');
  });

  it('a piece won only because its defender is pinned is still a pin', () => {
    const h = hintsFor('4k3/3n4/8/1B2b3/8/5N2/8/4K3 w - - 0 1', at('f3e5'))!;
    expect(text(h.idea)).toBe('יש כאן ריתוק. הכלי המרותק: הפרש ב-d7. מאחוריו: המלך ב-e8.');
  });

  it('a covered piece that a cheaper one takes is not called undefended', () => {
    const h = hintsFor('4k3/2p5/3r4/8/4N3/8/8/4K3 w - - 0 1', at('e4d6'))!;
    expect(text(h.idea)).toBe('אפשר לזכות בכלי.');
  });

  it("speaks of a threat only when the engine's threat really hurts", () => {
    const quiet = '4k3/pppp4/8/8/8/8/PPPP4/4K3 w - - 0 1';
    const idea = (threat: number) =>
      text(
        hintsFor(
          quiet,
          at('e1e2', {
            eval: { kind: 'cp', value: 0 },
            winPct: 50,
            threat: { uci: 'e8e7', eval: { kind: 'cp', value: threat } },
          }),
        )!.idea,
      );
    expect(idea(-60)).toBe('יש מסע טוב יותר. מה השתנה במסע האחרון של היריב?');
    expect(idea(-400)).toBe('ליריב יש איום. מה הוא רוצה לעשות?');
  });
});

describe('the tactic, named', () => {
  it("names a fork's two targets and marks them", () => {
    const h = hintsFor('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', at('b5c7'))!;
    expect(h.focus.sort()).toEqual([56, 60].sort()); // a8, e8
  });

  it('names the piece a move pins, and what is behind it', () => {
    // Bb5 pins the knight on c6 to the king on e8.
    const h = hintsFor('4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1', at('f1b5'))!;
    expect(text(h.idea)).toBe('יש כאן ריתוק. אפשר לרתק את הפרש ב-c6 אל המלך ב-e8.');
    expect(h.focus).toEqual([42, 60]); // c6, e8
  });
});
