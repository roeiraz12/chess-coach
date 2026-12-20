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
});

describe('game phase', () => {
  it('opening early with the pieces on, endgame with few left', () => {
    const start = positionOf('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')!;
    expect(phaseOf(start, 0)).toBe('opening');
    expect(phaseOf(start, 30)).toBe('middlegame');
    expect(phaseOf(positionOf('4k3/pp6/8/8/8/8/PP3R2/4K3 w - - 0 1')!, 60)).toBe('endgame');
  });
});
