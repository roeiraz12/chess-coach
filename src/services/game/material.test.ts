import { materialOf } from './material';

describe('taken pieces and the material lead', () => {
  it('nothing at the start', () => {
    const m = materialOf('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')!;
    expect(m.diff).toBe(0);
    expect(Object.values(m.taken.white).every((n) => n === 0)).toBe(true);
  });

  it('counts what each side took, and who is ahead', () => {
    // White took a knight and two pawns; Black took one pawn: White +4.
    const m = materialOf('r1bqkb1r/ppp2ppp/5n2/8/8/8/PPPP1PPP/RNBQKBNR w KQkq - 0 5')!;
    expect(m.taken.white).toMatchObject({ knight: 1, pawn: 2, queen: 0 });
    expect(m.taken.black).toMatchObject({ pawn: 1 });
    expect(m.diff).toBe(4);
  });
});
