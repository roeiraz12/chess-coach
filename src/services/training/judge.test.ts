import type { PositionEval } from '../../model/types';
import { winPct } from '../engine/uci';
import { judgeByEval, judgeKnown } from './judge';

const cp = (value: number) => ({ kind: 'cp' as const, value });
const before: PositionEval = {
  ply: 10,
  bestUci: 'g7g6',
  lineUci: ['g7g6'],
  eval: cp(-20), // Black, the mover, a little better
  winPct: winPct(cp(-20)),
  depth: 12,
  lines: [
    { uciMoves: ['g7g6'], eval: cp(-20) },
    { uciMoves: ['d8e7'], eval: cp(0) }, // ~2 points worse for Black: close enough
    { uciMoves: ['g8f6'], eval: cp(300) }, // far worse
  ],
};

describe('judging a try', () => {
  it('refuses the move played in the game with a word of its own', () => {
    expect(judgeKnown(before, 'g8f6', 'g8f6', 'black')).toBe('played');
  });

  it('accepts the best move, and a saved line close enough to it', () => {
    expect(judgeKnown(before, 'g7g6', 'g8f6', 'black')).toBe('correct');
    expect(judgeKnown(before, 'd8e7', 'b7b5', 'black')).toBe('correct');
  });

  it('refuses a saved line that loses too much', () => {
    expect(judgeKnown(before, 'g8f6', 'b7b5', 'black')).toBe('wrong');
  });

  it('leaves any other move to the engine, then judges by its eval', () => {
    expect(judgeKnown(before, 'a7a6', 'b7b5', 'black')).toBeUndefined();
    expect(judgeByEval(before, cp(-10), 'black')).toBe('correct');
    expect(judgeByEval(before, cp(250), 'black')).toBe('wrong');
  });
});
