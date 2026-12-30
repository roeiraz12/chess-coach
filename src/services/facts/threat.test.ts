import type { Eval, PositionEval } from '../../model/types';
import { winPct } from '../engine/uci';
import { engineThreat } from './threat';

const at = (ev: Eval, threat?: Eval): PositionEval => ({
  ply: 0,
  bestUci: 'a2a3',
  lineUci: ['a2a3'],
  eval: ev,
  winPct: winPct(ev),
  depth: 10,
  threat: threat && { uci: 'a7a6', eval: threat },
});
const cp = (value: number): Eval => ({ kind: 'cp', value });

describe("the engine's threat, read from a saved analysis", () => {
  it('is not one when passing only costs the usual tempo', () => {
    // 140 centipawns for a free move: as much as a quiet opening position gives.
    expect(engineThreat(at(cp(10), cp(-130)), 'white')).toBeUndefined();
    expect(engineThreat(at(cp(-10), cp(130)), 'black')).toBeUndefined();
    expect(engineThreat(at(cp(0)), 'white')).toBeUndefined();
  });

  it('is one when passing loses a lot, from the side of the user', () => {
    expect(engineThreat(at(cp(10), cp(-350)), 'white')).toMatchObject({ uci: 'a7a6' });
    expect(engineThreat(at(cp(-10), cp(350)), 'black')).toMatchObject({ uci: 'a7a6' });
    // The same numbers from the other side are good news, not a threat.
    expect(engineThreat(at(cp(10), cp(-350)), 'black')).toBeUndefined();
  });

  it('a mate always counts, even in a lost position; a mate for the user does not', () => {
    expect(engineThreat(at(cp(-1500), { kind: 'mate', value: -3 }), 'white')).toBeDefined();
    expect(engineThreat(at(cp(1500), { kind: 'mate', value: 3 }), 'white')).toBeUndefined();
  });
});
