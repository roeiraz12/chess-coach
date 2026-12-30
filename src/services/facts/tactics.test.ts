import { parseUci } from 'chessops/util';
import type { NormalMove } from 'chessops/types';
import { positionOf } from '../game/position';
import { phaseOf, tagsOfMove } from './tactics';

const tags = (fen: string, uci: string) =>
  tagsOfMove(positionOf(fen)!, parseUci(uci) as NormalMove);

describe('tactical tags of a move', () => {
  it('a knight attacking king and rook is a fork', () => {
    expect(tags('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', 'b5c7')).toContain('fork');
  });

  it('a bishop holding a knight in front of the king is a pin', () => {
    expect(tags('4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1', 'f1b5')).toContain('pin');
  });

  it('using a pin: landing where only a pinned pawn could take back', () => {
    // The g7 pawn is held in front of the king by the bishop on e5.
    expect(tags('7k/6p1/4Q3/4B3/8/8/8/6K1 w - - 0 1', 'e6h6')).toContain('pin');
    // The rook on e7 is held too, but it can still take on its own line.
    expect(tags('4k3/4r3/8/8/8/8/3N4/4RK2 w - - 0 1', 'd2e4')).not.toContain('pin');
  });

  it('not a pin: a pawn in front, a rook behind that is covered, or a bishop simply lost', () => {
    // Everyday moves: Bf4 looks at the c7 pawn (the queen behind it), Bc4 at f7 (the knight).
    const before = 'rnbqkb1r/ppp1pppp/5n2/3p4/3P4/2N5/PPP1PPPP/R1BQKBNR w KQkq - 0 3';
    expect(tags(before, 'c1f4')).not.toContain('pin');
    const pirc = 'rnbqk1nr/ppp1ppbp/3p2p1/8/3PP3/5N2/PPP2PPP/RNBQKB1R w KQkq - 0 4';
    expect(tags(pirc, 'f1c4')).not.toContain('pin');
    // The queen looks at the knight on d5 and the rook on d8, which the king covers.
    expect(tags('3rk3/8/8/3n4/8/8/8/3QK3 w - - 0 1', 'd1d2')).not.toContain('pin');
    // Bb5 "pins" the knight, but the a6 pawn takes the bishop.
    expect(tags('4k3/8/p1n5/8/8/8/8/4KB2 w - - 0 1', 'f1b5')).not.toContain('pin');
  });

  it('a rook checking the king with the queen behind is a skewer', () => {
    expect(tags('4q3/8/8/4k3/8/8/8/R5K1 w - - 0 1', 'a1e1')).toContain('skewer');
  });

  it('a knight stepping off the bishop’s line opens a discovered attack on the queen', () => {
    expect(tags('4k3/8/6q1/8/8/8/2N5/1B2K3 w - - 0 1', 'c2e3')).toContain('discovered-attack');
  });

  it('a rook mating on the eighth rank behind the pawns is a back-rank mate', () => {
    expect(tags('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'a1a8')).toEqual(['back-rank-mate']);
  });

  it('a bishop clearing the e-file threatens mate on the back rank', () => {
    expect(tags('6k1/5ppp/8/8/4B3/8/4R3/6K1 w - - 0 1', 'e4d5')).toContain('mate-threat');
  });

  it('a knight put where a pawn takes it is left undefended; a safe square is not', () => {
    // The black pawn on d6 takes on c5 and e5.
    expect(tags('4k3/8/3p4/8/4N3/8/8/4K3 w - - 0 1', 'e4c5')).toContain('hanging-piece');
    expect(tags('4k3/8/3p4/8/4N3/8/8/4K3 w - - 0 1', 'e4g5')).not.toContain('hanging-piece');
  });

  it('a piece traded evenly is not left hanging', () => {
    const ruy = 'r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4';
    expect(tags(ruy, 'b5c6')).not.toContain('hanging-piece');
  });
});

describe('game phase', () => {
  it('opening early with the pieces on, endgame with few left', () => {
    const start = positionOf('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')!;
    expect(phaseOf(start, 0)).toBe('opening');
    expect(phaseOf(start, 30)).toBe('middlegame');
    expect(phaseOf(positionOf('4k3/pp6/8/8/8/8/PP3R2/4K3 w - - 0 1')!, 60)).toBe('endgame');
  });
});
