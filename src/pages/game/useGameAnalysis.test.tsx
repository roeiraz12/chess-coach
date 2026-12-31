import 'fake-indexeddb/auto';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../db/db';
import type { AnalysisProfile, Game } from '../../model/types';
import { jobId } from '../../services/analysis/queue';
import { useGameAnalysis } from './useGameAnalysis';

const GAME: Game = {
  id: 'g1',
  pgnOriginal: '1. e4 e5 2. Nf3 *',
  pgnHash: 'h1',
  source: 'paste',
  platform: 'chess.com',
  white: 'me',
  black: 'them',
  userColor: 'white',
  result: '*',
  date: null,
  speed: 'blitz',
  variant: 'standard',
  excludedFromStats: false,
  tags: [],
  ownerId: null,
  createdAt: '2026-12-14T00:00:00.000Z',
  updatedAt: '2026-12-14T00:00:00.000Z',
  deletedAt: null,
};

beforeEach(async () => {
  await Promise.all([db.games.clear(), db.analyses.clear(), db.jobs.clear()]);
  await db.games.put(GAME);
});

describe('useGameAnalysis', () => {
  it('asks for nothing until the level is known, then only for that level', async () => {
    const { result, rerender } = renderHook(
      ({ level }: { level: AnalysisProfile | undefined }) => useGameAnalysis(GAME, level),
      { initialProps: { level: undefined as AnalysisProfile | undefined } },
    );
    expect(result.current.run).toEqual({ kind: 'running', progress: null });
    await new Promise((r) => setTimeout(r, 30));
    expect(await db.jobs.count()).toBe(0);
    rerender({ level: 'fast' });
    await waitFor(async () => expect(await db.jobs.count()).toBe(1));
    expect(await db.jobs.toCollection().primaryKeys()).toEqual([jobId('g1', 'fast')]);
  });

  it('asks again when the job is marked done without an analysis while the game is open', async () => {
    renderHook(() => useGameAnalysis(GAME, 'fast'));
    await waitFor(async () => expect(await db.jobs.count()).toBe(1));
    await db.jobs.update(jobId('g1', 'fast'), { status: 'done' }); // as a transfer file did
    await waitFor(async () =>
      expect((await db.jobs.get(jobId('g1', 'fast')))?.status).toBe('queued'),
    );
  });
});
