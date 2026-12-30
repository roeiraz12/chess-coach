import { makeUci } from 'chessops/util';
import { positionOf } from '../game/position';
import {
  balance,
  codeThreat,
  exposed,
  hangingPieces,
  mateInOne,
  passTurn,
  squareName,
} from './board';

const pos = (fen: string) => positionOf(fen)!;
const sq = (s: string) =>
  ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].indexOf(s[0]!) + 8 * (Number(s[1]) - 1);

describe('board facts', () => {
  it('counts material from one side', () => {
    expect(balance(pos('4k3/8/8/4n3/8/8/1B6/R3K3 w - - 0 1'), 'white')).toBe(5);
  });

  it('finds undefended pieces: attacked and not defended, or attacked by a cheaper piece', () => {
    // The knight on e5 is attacked by the bishop and not defended.
    expect(
      hangingPieces(pos('4k3/8/8/4n3/8/8/1B6/4K3 w - - 0 1'), 'black').map(squareName),
    ).toEqual(['e5']);
    // Defended by a pawn: not hanging. A queen attacked by a knight: hanging all the same.
    expect(hangingPieces(pos('4k3/8/5p2/4n3/8/8/1B6/4K3 w - - 0 1'), 'black')).toEqual([]);
    expect(
      hangingPieces(pos('4k3/5p2/4q3/8/3N4/8/8/4K3 w - - 0 1'), 'black').map(squareName),
    ).toEqual(['e6']);
  });

  it('plays the exchange out: counts attackers and defenders, lined-up pieces and pins', () => {
    const on = (fen: string, square: string) => {
      const e = exposed(pos(fen), sq(square));
      return e && { from: squareName(e.from), gain: e.gain, why: e.why };
    };
    // Two rooks in line against one defender: a knight is won. With a second defender it is not.
    expect(on('3r2k1/3r4/8/3N4/8/8/8/3R2K1 w - - 0 1', 'd5')).toEqual({
      from: 'd7',
      gain: 3,
      why: 'outnumbered',
    });
    expect(on('3r2k1/3r4/8/3N4/8/4P3/3R4/3R2K1 w - - 0 1', 'd5')).toBeUndefined();
    // A bishop for a defended knight is an even trade.
    expect(on('4k3/8/5p2/4n3/8/8/1B6/4K3 w - - 0 1', 'e5')).toBeUndefined();
    // The only defender is pinned to its king: the bishop is won after all.
    expect(on('4k3/3n4/8/1B2b3/8/5N2/8/4K3 w - - 0 1', 'e5')).toEqual({
      from: 'f3',
      gain: 3,
      why: 'outnumbered',
    });
    // The king takes an uncovered piece, never a covered one.
    expect(on('8/8/8/3k4/4N3/8/8/4K3 w - - 0 1', 'e4')?.from).toBe('d5');
    expect(on('8/8/8/3k4/4N3/3P4/8/4K3 w - - 0 1', 'e4')).toBeUndefined();
  });

  it('finds a mate in one, and passes the turn only when not in check', () => {
    expect(makeUci(mateInOne(pos('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1'))!)).toBe('a1a8');
    expect(passTurn(pos('4k3/8/8/8/8/8/8/R3K2r w - - 0 1'))).toBeUndefined(); // White in check
  });

  it("names the opponent's threat: mate in one first, then an undefended piece, then a fork", () => {
    const mate = codeThreat(pos('6k1/5ppp/8/8/8/8/8/R5K1 b - - 0 1'));
    expect(mate?.kind).toBe('mate-in-one');
    expect(makeUci(mate!.move)).toBe('a1a8');

    const capture = codeThreat(pos('4k3/8/8/4n3/8/8/1B6/4K3 b - - 0 1'));
    expect(capture).toMatchObject({ kind: 'hanging-capture', target: sq('e5') });

    const fork = codeThreat(pos('r3k3/8/8/1N6/8/8/8/4K3 b - - 0 1'));
    expect(fork?.kind).toBe('fork-in-one');
    expect(makeUci(fork!.move)).toBe('b5c7');

    expect(codeThreat(pos('4k3/8/8/8/8/8/8/4K3 b - - 0 1'))).toBeUndefined();
  });
});
