import { positionOf } from '../game/position';
import { safetyArrows } from './safety';

const arrows = (fen: string, user: 'white' | 'black') => safetyArrows(positionOf(fen)!, user);

describe('piece safety', () => {
  it('a red arrow from the cheapest attacker to my piece in danger', () => {
    // White knight on e5 undefended, attacked by Black's pawn d6 and queen e7.
    const fen = '4k3/4q3/3p4/4N3/8/8/8/4K3 w - - 0 1';
    expect(arrows(fen, 'white')).toEqual([{ uci: 'd6e5', brush: 'red' }]);
  });

  it('a green arrow to a piece I can win', () => {
    // Black's rook on a5 is attacked by White's bishop d2? no: by the knight b3, undefended.
    const fen = '4k3/8/8/r7/8/1N6/8/4K3 w - - 0 1';
    expect(arrows(fen, 'white')).toEqual([{ uci: 'b3a5', brush: 'green' }]);
  });

  it('a defended piece attacked by a dearer one is safe; pawns are left out', () => {
    // White knight d4 defended by pawn c3, attacked by Black's rook d8. White pawn h4 hanging.
    const fen = '3rk3/8/8/8/3N3P/2P5/8/4K3 w - - 0 1';
    expect(arrows(fen, 'white')).toEqual([]);
  });

  it("from the user's side: as Black, the same board reads the other way", () => {
    const fen = '4k3/8/8/r7/8/1N6/8/4K3 b - - 0 1';
    expect(arrows(fen, 'black')).toEqual([{ uci: 'b3a5', brush: 'red' }]);
  });
});
