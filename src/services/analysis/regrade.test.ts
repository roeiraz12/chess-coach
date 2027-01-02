import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { ChessCoachDb } from '../../db/db';
import type { AnalysisProfile, Eval, Game, GameAnalysis } from '../../model/types';
import { ALGORITHM_VERSION } from '../engine/config';
import { analyseGame } from './analyseGame';
import { regradeGame, regradeOld } from './regrade';

// 3...Nf6?? lets White mate at once.
const SCHOLAR = '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';
const AFTER_NF6 = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';

let n = 0;

function game(id: string, extra: Partial<Game> = {}): Game {
  return {
    id,
    pgnOriginal: SCHOLAR,
    pgnHash: `h-${id}`,
    source: 'paste',
    platform: 'chess.com',
    white: 'me',
    black: 'them',
    userColor: null,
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

/** Equal everywhere (or `cp` for White at the end of the opening), then mate after 3...Nf6. */
const engine = (cp = 0) => ({
  engineId: () =>
    Promise.resolve({
      name: 'stockfish' as const,
      version: '19.0.1',
      build: 'lite-single' as const,
      nnueNet: 'nn-test.nnue',
    }),
  analyse: (fen: string) => {
    const ev: Eval = fen === AFTER_NF6 ? { kind: 'mate', value: 1 } : { kind: 'cp', value: cp };
    return Promise.resolve({
      bestmove: 'a2a3',
      lines: [{ uciMoves: ['a2a3'], eval: ev }],
      depth: 10,
    });
  },
});

async function analysed(...games: Game[]) {
  const database = new ChessCoachDb(`regrade-test-${++n}`);
  await database.games.bulkPut(games);
  for (const g of games) {
    await analyseGame({ game: g, profile: 'fast', engine: engine(), database });
  }
  return database;
}

const old = (a: GameAnalysis): GameAnalysis => ({ ...a, algorithmVersion: 1, moves: [] });

describe('regradeGame', () => {
  it('finds the key moments once the color is known', async () => {
    const database = await analysed(game('g'));
    expect((await database.analyses.toArray())[0]?.keyMomentPlies).toEqual([]);
    await database.games.update('g', { userColor: 'black' });
    await regradeGame('g', database);
    const [a] = await database.analyses.toArray();
    expect(a?.keyMomentPlies).toEqual([6]); // 3...Nf6
    expect(a?.moves[5]?.isUserMove).toBe(true);
  });
});

describe('regradeOld', () => {
  it('does not overwrite an analysis the queue finished meanwhile', async () => {
    const database = await analysed(game('g1'), game('g2'));
    const finished = await database.analyses.toArray();
    await database.analyses.bulkPut(
      finished.map((a) => ({ ...old(a), status: 'partial', positions: a.positions.slice(0, 3) })),
    );
    // While the first game is graded, the queue finishes both.
    const get = database.games.get.bind(database.games);
    vi.spyOn(database.games, 'get').mockImplementationOnce((async (id: string) => {
      await database.analyses.bulkPut(finished);
      return get(id);
    }) as typeof database.games.get);
    await regradeOld(database);
    for (const a of await database.analyses.toArray()) {
      expect(a.status).toBe('complete');
      expect(a.positions).toHaveLength(8);
    }
  });

  it('keeps the accuracy of the level that finished last, whatever the order of the records', async () => {
    const database = await analysed(game('g'));
    const levels: AnalysisProfile[] = ['balanced', 'deep'];
    for (const [i, profile] of levels.entries()) {
      // White a little better at every move here, so each level scores the game differently.
      const a = await analyseGame({
        game: game('g'),
        profile,
        engine: engine(200 * (i + 1)),
        database,
      });
      await database.analyses.update(a.id, { updatedAt: `2099-01-0${i + 1}T00:00:00.000Z` });
    }
    const last = (await database.games.get('g'))!.accuracy!;
    const all = await database.analyses.toArray();
    expect(new Set(all.map((a) => a.accuracyBlack)).size).toBe(3);
    // Both orders: old records are graded in the order of their ids.
    for (const first of all) {
      await database.analyses.bulkPut(all);
      await database.analyses.put(old(first));
      expect(await regradeOld(database)).toBe(1);
      expect((await database.games.get('g'))?.accuracy).toEqual(last);
    }
    expect((await database.analyses.toArray()).map((a) => a.algorithmVersion)).toEqual(
      Array(3).fill(ALGORITHM_VERSION),
    );
  });
});
