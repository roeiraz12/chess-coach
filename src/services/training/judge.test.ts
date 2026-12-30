import type { PositionEval } from '../../model/types';
import { winPct } from '../engine/uci';
import { judgeByEval, judgeEnd, judgeKnown } from './judge';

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

  it('a mate is correct for both colours, even when the best move was a mate too', () => {
    const winning = (mate: number): PositionEval => {
      const ev = { kind: 'mate' as const, value: mate };
      return { ...before, eval: ev, winPct: winPct(ev), lines: undefined };
    };
    // Black is mated by the queen on f7; White is mated by the queen on h4.
    const blackMated = 'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4';
    const whiteMated = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
    expect(judgeEnd(winning(1), blackMated, 'white')).toBe('correct');
    expect(judgeEnd(winning(-1), whiteMated, 'black')).toBe('correct');
  });

  it('a stalemate is a draw: wrong when winning, correct when losing', () => {
    const stalemate = '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1';
    const at = (value: number) => ({ ...before, eval: cp(value), winPct: winPct(cp(value)) });
    expect(judgeEnd(at(900), stalemate, 'white')).toBe('wrong');
    expect(judgeEnd(at(-900), stalemate, 'white')).toBe('correct');
  });

  it('says nothing about a position where the game goes on', () => {
    expect(judgeEnd(before, '7k/8/6K1/8/8/8/8/5Q2 b - - 0 1', 'white')).toBeUndefined();
  });
});
