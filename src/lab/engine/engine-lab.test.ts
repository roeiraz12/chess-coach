import { parseFen } from 'chessops/fen';
import { Chess } from 'chessops/chess';
import { BENCH_GAME_PGN, BENCH_POSITIONS, benchCriticalPlies } from './positions';
import { pgnToPositions } from './pgn-positions';
import { parseBestMove, parseInfo, toWhitePov, winPct } from '../../services/engine/uci';
import { hiddenBetween } from './bench';

describe('bench material', () => {
  it('bench game is legal and has 87 plies', () => {
    const [game] = pgnToPositions(BENCH_GAME_PGN);
    expect(game?.moves).toHaveLength(87);
    expect(game?.fens).toHaveLength(88);
  });

  it('every bench position is a legal position', () => {
    for (const { name, fen } of BENCH_POSITIONS) {
      const setup = parseFen(fen).unwrap();
      expect(Chess.fromSetup(setup).isOk, name).toBe(true);
    }
  });

  it('critical plies are every 10th ply', () => {
    expect(benchCriticalPlies(88)).toEqual([10, 20, 30, 40, 50, 60, 70, 80]);
  });

  it('reports an illegal move with its ply', () => {
    expect(() => pgnToPositions('1. e4 e5 2. Ke3')).toThrow(/ply 3/);
  });

  it('counts hidden time only inside the window', () => {
    const changes = [
      { atMs: 100, state: 'hidden' as const },
      { atMs: 300, state: 'visible' as const },
      { atMs: 500, state: 'hidden' as const },
    ];
    expect(hiddenBetween(changes, 0, 400)).toBe(200);
    expect(hiddenBetween(changes, 200, 600)).toBe(200);
    expect(hiddenBetween([], 0, 1000)).toBe(0);
  });
});

describe('uci parsing', () => {
  it('parses an info line with a bound and a pv', () => {
    const info = parseInfo(
      'info depth 22 seldepth 37 multipv 2 score cp -25 upperbound nodes 1000605 nps 635304 hashfull 381 time 1575 pv e2e4 e7e5',
    );
    expect(info).toEqual({
      depth: 22,
      multipv: 2,
      score: { kind: 'cp', value: -25 },
      bound: 'upper',
      nodes: 1000605,
      nps: 635304,
      timeMs: 1575,
      pv: ['e2e4', 'e7e5'],
    });
  });

  it('parses mate scores and ignores info strings', () => {
    expect(parseInfo('info depth 5 score mate -3 nodes 10 pv a1a2')?.score).toEqual({
      kind: 'mate',
      value: -3,
    });
    expect(parseInfo('info string NNUE evaluation')).toBeNull();
  });

  it('parses bestmove', () => {
    expect(parseBestMove('bestmove e2e4 ponder e7e5')).toBe('e2e4');
    expect(parseBestMove('info depth 1')).toBeNull();
  });

  it('turns side-to-move scores into White point of view', () => {
    expect(toWhitePov({ kind: 'cp', value: 40 }, 'b')).toEqual({ kind: 'cp', value: -40 });
  });

  it('Win% is 50 at equality and symmetric', () => {
    expect(winPct({ kind: 'cp', value: 0 })).toBeCloseTo(50);
    const up = winPct({ kind: 'cp', value: 300 });
    expect(up + winPct({ kind: 'cp', value: -300 })).toBeCloseTo(100);
    expect(winPct({ kind: 'mate', value: 2 })).toBeGreaterThan(97);
  });
});
