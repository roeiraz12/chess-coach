import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { ChessCoachDb } from '../../db/db';
import type { Eval, Game } from '../../model/types';
import { analyseGame } from '../analysis/analyseGame';
import { loadPractice, startPractice } from './practice';

// 3...Nf6?? lets White mate at once: the user (Black) blundered at ply 6.
const SCHOLAR = '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';
const AFTER_NF6 = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
const now = new Date('2027-01-02T10:00:00');
let n = 0;

const game = (id: string, extra: Partial<Game> = {}): Game => ({
  id,
  pgnOriginal: SCHOLAR,
  pgnHash: `h-${id}`,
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
  createdAt: now.toISOString(),
  updatedAt: now.toISOString(),
  deletedAt: null,
  ...extra,
});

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
      bestmove: 'g7g6',
      lines: [{ uciMoves: ['g7g6'], eval: ev }],
      depth: 10,
    });
  },
};

beforeEach(() => localStorage.clear());

describe('practice this', () => {
  it('makes an exercise of each moment, keeps items it already has, and skips deleted games', async () => {
    const database = new ChessCoachDb(`practice-test-${++n}`);
    await database.games.bulkPut([game('g1'), game('g2', { deletedAt: now.toISOString() })]);
    for (const id of ['g1', 'g2'])
      await analyseGame({
        game: (await database.games.get(id))!,
        profile: 'fast',
        engine,
        database,
      });

    const moments = [
      { gameId: 'g1', ply: 6, when: '2026-12-01' },
      { gameId: 'g2', ply: 6, when: '2026-12-02' },
    ];
    const session = await startPractice(moments, database, now);
    expect(session).toMatchObject({ kind: 'practice-theme', currentIndex: 0 });
    expect(session!.itemIds).toHaveLength(1);
    const [item] = await database.trainingItems.toArray();
    expect(item).toMatchObject({ sourceGameId: 'g1', sourcePly: 6, playedUci: 'g8f6' });
    expect(loadPractice()).toEqual(session);

    // Practised before: the item keeps its history.
    await database.trainingItems.update(item!.id, {
      history: [{ at: now.toISOString(), result: 'wrong', hintsUsed: 0 }],
    });
    await startPractice(moments, database, now);
    expect((await database.trainingItems.get(item!.id))!.history).toHaveLength(1);

    expect(await startPractice(moments.slice(1), database, now)).toBeNull();
  });
});
