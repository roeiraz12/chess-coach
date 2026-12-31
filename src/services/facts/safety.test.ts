import { parseUci } from 'chessops/util';
import type { NormalMove } from 'chessops/types';
import golden from '../../../fixtures/lichess-golden.json';
import { pgnToPositions } from '../../lab/engine/pgn-positions';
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

  it('no arrow for a capture that is not legal: the king into a covered piece, a pinned piece', () => {
    expect(arrows('8/8/8/3k4/4N3/3P4/8/4K3 w - - 0 1', 'white')).toEqual([]);
    expect(arrows('4k3/4b3/8/6N1/8/8/8/K3R3 w - - 0 1', 'white')).toEqual([]);
  });

  it('two attackers against one defender: in danger', () => {
    expect(arrows('3r2k1/3r4/8/3N4/8/8/8/3R2K1 w - - 0 1', 'white')).toEqual([
      { uci: 'd7d5', brush: 'red' },
    ]);
  });

  it('every arrow in the golden games is a legal capture for its side', () => {
    let count = 0;
    for (const game of golden.games) {
      for (const fen of pgnToPositions(game.moves)[0]!.fens) {
        const pos = positionOf(fen)!;
        for (const arrow of safetyArrows(pos, pos.turn)) {
          const { from, to } = parseUci(arrow.uci) as NormalMove;
          const by = pos.clone();
          by.turn = pos.board.get(from)!.color;
          by.epSquare = undefined;
          expect(by.board.get(to)?.color, `${fen} ${arrow.uci}`).not.toBe(by.turn);
          expect(by.dests(from).has(to), `${fen} ${arrow.uci}`).toBe(true);
          count++;
        }
      }
    }
    expect(count).toBeGreaterThan(100);
  });

  it("from the user's side: as Black, the same board reads the other way", () => {
    const fen = '4k3/8/8/r7/8/1N6/8/4K3 b - - 0 1';
    expect(arrows(fen, 'black')).toEqual([{ uci: 'b3a5', brush: 'red' }]);
  });
});
