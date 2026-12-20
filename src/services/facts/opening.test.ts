import { pgnToPositions } from '../../lab/engine/pgn-positions';
import { openingFlags } from './opening';

const flags = (pgn: string, user: 'white' | 'black', book: number[] = []) => {
  const [g] = pgnToPositions(pgn);
  return openingFlags(g!.fens, g!.moves, user, new Set(book));
};

describe('opening principles', () => {
  it('flags the queen out early with the minor pieces at home', () => {
    const f = flags('1. e4 e5 2. Qh5 Nc6 3. Bc4 g6 *', 'white');
    expect(f[2]).toEqual(['early-queen']); // 2. Qh5
    expect(f[4]).toEqual([]); // 3. Bc4
  });

  it('does not flag a book move', () => {
    // The Scandinavian: 2...Qxd5 is theory.
    expect(flags('1. e4 d5 2. exd5 Qxd5 *', 'black', [4])[3]).toEqual([]);
  });

  it('flags the same piece moved twice in the opening, not a capture', () => {
    const f = flags('1. Nf3 d5 2. Ng5 e5 3. Nxf7 *', 'white');
    expect(f[2]).toEqual(['same-piece-twice']); // 2. Ng5
    expect(f[4]).toEqual([]); // 3. Nxf7 takes
  });

  it('flags no castling by move 12', () => {
    const moves =
      '1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8 5. Nf3 Nf6 6. Ng1 Ng8 7. Nf3 Nf6 8. Ng1 Ng8 ' +
      '9. Nf3 Nf6 10. Ng1 Ng8 11. Nf3 Nf6 12. a3 a6 *';
    const f = flags(moves, 'white');
    expect(f[22]).toContain('no-castle-by-12'); // 12. a3
  });

  it('flags a pawn pushed in front of the castled king', () => {
    const f = flags('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O Nf6 5. h3 d6 6. g4 *', 'white');
    expect(f[8]).toEqual(['king-pawn-moves']); // 5. h3
    expect(f[10]).toEqual(['king-pawn-moves']); // 6. g4
    expect(f[6]).toEqual([]); // 4. O-O
  });
});
