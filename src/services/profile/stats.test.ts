import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { ChessCoachDb } from '../../db/db';
import type { Eval, Game, GameAnalysis, MoveAnalysis } from '../../model/types';
import { analyseGame } from '../analysis/analyseGame';
import { regradeGame } from '../analysis/regrade';
import { fillStats, statsOf } from './stats';

// 3...Nf6?? lets White mate at once.
const SCHOLAR = '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';
const AFTER_NF6 = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';

let n = 0;

function game(extra: Partial<Game> = {}): Game {
  return {
    id: 'g',
    pgnOriginal: SCHOLAR,
    pgnHash: 'h-g',
    source: 'paste',
    platform: 'chess.com',
    white: 'them',
    black: 'me',
    userColor: 'black',
    result: '1-0',
    date: null,
    speed: 'blitz',
    variant: 'standard',
    excludedFromStats: false,
    tags: [],
    ownerId: null,
    createdAt: '2026-12-14T00:00:00.000Z',
    updatedAt: '2026-12-14T00:00:00.000Z',
    deletedAt: null,
    ...extra,
  };
}

const engine = {
  engineId: () =>
    Promise.resolve({
      name: 'stockfish' as const,
      version: '19.0.1',
      build: 'lite-single' as const,
      nnueNet: 'nn-test.nnue',
    }),
  analyse: (fen: string) => {
    const ev: Eval = fen === AFTER_NF6 ? { kind: 'mate', value: 1 } : { kind: 'cp', value: 0 };
    return Promise.resolve({
      bestmove: 'a2a3',
      lines: [{ uciMoves: ['a2a3'], eval: ev }],
      depth: 10,
    });
  },
};

async function analysed(g = game()) {
  const database = new ChessCoachDb(`stats-test-${++n}`);
  await database.games.put(g);
  const analysis = await analyseGame({ game: g, profile: 'fast', engine, database });
  return { database, analysis };
}

describe('the per-game summary', () => {
  it('is written when an analysis completes', async () => {
    const { database, analysis } = await analysed();
    const stats = await database.gameStats.get(analysis.id);
    expect(stats).toMatchObject({
      gameId: 'g',
      profile: 'fast',
      engineBuild: 'lite-single',
      userColor: 'black',
      losingPly: 6,
      winningPly: null,
    });
    expect(stats?.errors).toEqual([
      expect.objectContaining({ ply: 6, playedUci: 'g8f6', classification: 'blunder' }),
    ]);
    expect(stats?.accuracy).toBe(analysis.accuracyBlack);
  });

  it('follows the user color: gone when unknown, back when it is set', async () => {
    const { database, analysis } = await analysed();
    await database.games.update('g', { userColor: null });
    await regradeGame('g', database);
    expect(await database.gameStats.get(analysis.id)).toBeUndefined();
    await database.games.update('g', { userColor: 'white' });
    await regradeGame('g', database);
    expect((await database.gameStats.get(analysis.id))?.winningPly).toBe(6);
  });

  it('is filled for analyses that have none, or an older one, and only those', async () => {
    const { database, analysis } = await analysed();
    await database.gameStats.clear();
    expect(await fillStats(database)).toBe(1);
    expect(await fillStats(database)).toBe(0);
    await database.analyses.update(analysis.id, { updatedAt: '2099-01-01T00:00:00.000Z' });
    expect(await fillStats(database)).toBe(1);
    expect((await database.gameStats.get(analysis.id))?.analysisUpdatedAt).toBe(
      '2099-01-01T00:00:00.000Z',
    );
  });
});

describe('statsOf', () => {
  const move = (extra: Partial<MoveAnalysis>): MoveAnalysis =>
    ({
      ply: 1,
      isUserMove: true,
      positionKey: 'k',
      playedUci: 'e2e4',
      winPctBefore: 50,
      winPctAfter: 50,
      classification: 'good',
      isBook: false,
      tags: [],
      openingPrincipleFlags: [],
      opportunities: [],
      phase: 'middlegame',
      underTimePressure: null,
      ...extra,
    }) as MoveAnalysis;
  const analysis = (moves: MoveAnalysis[]) =>
    ({
      id: 'a',
      gameId: 'g',
      profile: 'fast',
      engine: { build: 'lite-single', nnueNet: 'n' },
      algorithmVersion: 11,
      status: 'complete',
      updatedAt: 'u',
      positions: [],
      moves,
    }) as unknown as GameAnalysis;

  it('counts phases without book moves or decided positions, and time pressure apart', () => {
    const stats = statsOf(
      analysis([
        move({ ply: 1, isBook: true, classification: 'book', phase: 'opening' }),
        move({ ply: 3, classification: 'mistake', phase: 'opening', underTimePressure: false }),
        move({ ply: 5, classification: 'inaccuracy', underTimePressure: true, timeSpentMs: 4000 }),
        move({ ply: 7, classification: 'blunder', winPctBefore: 90 }), // already winning
        move({ ply: 8, isUserMove: false, classification: 'blunder' }),
      ]),
      'white',
    )!;
    expect(stats.phases.opening).toEqual({ moves: 1, mistakes: 1, errors: 1 });
    expect(stats.phases.middlegame).toEqual({ moves: 1, mistakes: 0, errors: 1 });
    expect(stats.clock).toEqual({
      pressure: { moves: 1, mistakes: 0, errors: 1 },
      calm: { moves: 1, mistakes: 1, errors: 1 },
      spentMs: 4000,
      timedMoves: 1,
    });
    expect(stats.errors.map((e) => e.ply)).toEqual([3, 5, 7]);
  });

  it('keeps opportunities, hanging pieces and opening principles with their ply', () => {
    const stats = statsOf(
      analysis([
        move({
          ply: 2,
          opportunities: [{ kind: 'attack', theme: 'fork', found: false }],
          tags: ['hanging-piece'],
          openingPrincipleFlags: ['early-queen'],
          classification: 'mistake',
        }),
      ]),
      'black',
    )!;
    expect(stats.opportunities).toEqual([{ kind: 'attack', theme: 'fork', found: false, ply: 2 }]);
    expect(stats.hanging).toEqual([2]);
    expect(stats.principles).toEqual([{ ply: 2, flag: 'early-queen', costly: true }]);
    expect(stats.clock).toBeNull();
  });

  it('is null for a partial analysis or an unknown color', () => {
    expect(statsOf({ ...analysis([]), status: 'partial' }, 'white')).toBeNull();
    expect(statsOf(analysis([]), null)).toBeNull();
  });
});
