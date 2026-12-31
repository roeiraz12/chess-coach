import type { Eval } from '../../model/types';
import { positionOf } from '../game/position';
import { balance } from './board';
import {
  attackChance,
  materialAlong,
  opportunitiesAt,
  type OpportunityInput,
} from './opportunities';

const pos = (fen: string) => positionOf(fen)!;
const cp = (value: number): Eval => ({ kind: 'cp', value });

function input(fen: string, extra: Partial<OpportunityInput>): OpportunityInput {
  const before = pos(fen);
  return {
    before,
    baselineBalance: balance(before, before.turn),
    bestUci: null,
    bestLine: [],
    bestEval: cp(0),
    playedUci: '',
    lineAfter: [],
    evalAfter: cp(0),
    ...extra,
  };
}

describe('material along a line', () => {
  it('counts what the line takes, after the reply, and the piece lost', () => {
    // A white knight on c5 that the pawn takes: White is down a knight, at once.
    const line = materialAlong(pos('4k3/8/3p4/2N5/8/8/8/4K3 b - - 0 1'), ['d6c5'], 'white');
    expect(line).toMatchObject({ end: -3, lost: 'knight', mated: false });
  });

  it('does not count a capture half-way through an exchange', () => {
    // Nxe5 dxe5: White took a pawn and lost the knight; measured after the recapture, −2.
    const line = materialAlong(
      pos('4k3/3p4/8/4p3/8/5N2/8/4K3 w - - 0 1'),
      ['f3e5', 'd7d6', 'e5f7', 'e8f7'],
      'white',
      2,
    );
    expect(line.end).toBe(-2);
  });

  it('does not stop in the middle of an exchange at either end of the line', () => {
    // The window ends on Rxd2, with Rxd2 still to come: an even trade, no rook lost.
    const twoRooks = pos('3rk3/8/8/8/8/8/3R4/3RK3 w - - 0 1');
    expect(materialAlong(twoRooks, ['e1f1', 'd8d2', 'd1d2'], 'white', 1).end).toBe(0);
    // The line itself ends on Rxd8, with Kxd8 still to come: no rook won.
    const oneRook = pos('3rk3/8/8/8/8/8/3R4/4K3 w - - 0 1');
    expect(materialAlong(oneRook, ['d2d8'], 'white')).toMatchObject({ gain: 0, end: 0 });
  });
});

describe('opportunities (spec 11.2)', () => {
  const fork = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';
  const forkLine = ['b5c7', 'e8d8', 'c7a8'];

  it('a winning fork is an attacking chance, found when played', () => {
    const i = input(fork, {
      bestUci: 'b5c7',
      bestLine: forkLine,
      playedUci: 'b5c7',
      lineAfter: forkLine.slice(1),
    });
    expect(attackChance(i)).toMatchObject({ theme: 'fork', gain: 5 });
    expect(opportunitiesAt(i, new Set()).opportunities).toEqual([
      { kind: 'attack', theme: 'fork', found: true },
    ]);
  });

  it('missed when another move wins nothing, and counted once while it stays', () => {
    const i = input(fork, {
      bestUci: 'b5c7',
      bestLine: forkLine,
      playedUci: 'e1e2',
      lineAfter: ['e8d7'],
    });
    const first = opportunitiesAt(i, new Set());
    expect(first.opportunities).toEqual([{ kind: 'attack', theme: 'fork', found: false }]);
    // The same fork still there on the next move: not counted again.
    expect(opportunitiesAt(i, first.keys).opportunities).toEqual([]);
  });

  it('a mate threat to stop is a defensive chance, missed if the user gets mated', () => {
    const backRank = '6k1/5ppp/8/8/8/8/8/R5K1 b - - 0 1';
    const stopped = opportunitiesAt(input(backRank, { playedUci: 'h7h6' }), new Set());
    expect(stopped.opportunities).toEqual([{ kind: 'defense', theme: 'mate-in-one', found: true }]);
    const missed = opportunitiesAt(
      input(backRank, { playedUci: 'g8f8', evalAfter: { kind: 'mate', value: 2 } }),
      new Set(),
    );
    expect(missed.opportunities).toEqual([{ kind: 'defense', theme: 'mate-in-one', found: false }]);
  });

  it('a free piece is named before a pin that taking it happens to make', () => {
    // Bxb5 takes the queen for nothing, and holds the knight on d7 in front of the king.
    const i = input('4k3/3n4/8/1q6/8/3B4/8/4K3 w - - 0 1', {
      bestUci: 'd3b5',
      bestLine: ['d3b5', 'e8e7'],
    });
    expect(attackChance(i)).toMatchObject({ theme: 'hanging-capture', gain: 9 });
  });

  it('no chance when the best move wins nothing', () => {
    expect(
      attackChance(
        input('4k3/8/8/8/8/8/8/R3K3 w - - 0 1', { bestUci: 'a1a2', bestLine: ['a1a2'] }),
      ),
    ).toBeUndefined();
  });
});
