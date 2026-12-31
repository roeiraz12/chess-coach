import 'fake-indexeddb/auto';
import { Dexie } from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChessCoachDb, DEFAULT_SETTINGS, saveProfile } from '../../db/db';
import type { AnalysisJob, EngineId, Game } from '../../model/types';
import { AbortError, type AnalyseOptions } from '../engine/engineService';
import { analyseGame, findAnalysis } from './analyseGame';
import {
  MAX_ATTEMPTS,
  MAX_ATTEMPTS_EVER,
  QueueRunner,
  enqueueOpened,
  ensureJobs,
  jobId,
  nextJob,
  queueCounts,
  queueStore,
  tidyJobs,
} from './queue';

let n = 0;
/** A new database whose app-wide analysis level is Fast. */
async function freshDbAsync(level: 'fast' | 'balanced' | 'deep' = 'fast') {
  const database = new ChessCoachDb(`queue-test-${++n}`);
  await saveProfile({ settings: { ...DEFAULT_SETTINGS, analysisProfile: level } }, database);
  return database;
}

function game(id: string, date: string | null, extra: Partial<Game> = {}): Game {
  return {
    id,
    pgnOriginal: '1. e4 e5 2. Nf3 *',
    pgnHash: `h-${id}`,
    source: 'paste',
    platform: 'chess.com',
    white: 'me',
    black: 'them',
    userColor: 'white',
    result: '*',
    date,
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

const ENGINE: EngineId = {
  name: 'stockfish',
  version: '19.0.1',
  build: 'lite-single',
  nnueNet: 'nn-test.nnue',
};

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** `fail`: true, or 'games': only the positions of a game (the start position works). */
function fakeEngine(options: { fail?: boolean | 'games' } = {}) {
  const calls: string[] = [];
  return {
    calls,
    options,
    engineId: () => Promise.resolve(ENGINE),
    async analyse(fen: string, o: AnalyseOptions) {
      if (o.signal?.aborted) throw new AbortError();
      await new Promise((r) => setTimeout(r, 1));
      if (options.fail === true || (options.fail && fen !== START))
        throw new Error('engine crashed');
      calls.push(fen);
      return {
        bestmove: 'a2a3',
        lines: [{ uciMoves: ['a2a3'], eval: { kind: 'cp' as const, value: 0 } }],
        depth: 5,
      };
    },
  };
}

const runners: QueueRunner[] = [];
function runner(database: ChessCoachDb, engine = fakeEngine()) {
  const r = new QueueRunner({ database, engine, troubleWaitsMs: [5] });
  runners.push(r);
  return r;
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined); // the queue tells of trouble
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const r of runners.splice(0)) {
    r.resume();
    await r.stop();
  }
});

describe('ensureJobs', () => {
  it('adds a job at the app level for every game that can be analysed, newest first', async () => {
    const database = await freshDbAsync();
    await database.games.bulkPut([
      game('old', '2026-01-01T00:00:00.000Z'),
      game('new', '2026-12-01T00:00:00.000Z'),
      game('960', '2026-12-02T00:00:00.000Z', { variant: 'chess960' }),
      game('gone', '2026-12-03T00:00:00.000Z', { deletedAt: '2026-12-04T00:00:00.000Z' }),
    ]);
    expect(await ensureJobs(database)).toBe(2);
    expect(await ensureJobs(database)).toBe(0); // no duplicates
    expect((await nextJob(database))?.id).toBe(jobId('new', 'fast'));
    expect(await queueCounts(database)).toEqual({ done: 0, total: 2, pending: 2 });
  });

  it('reads no analysis of a game that has a job, and marks a game analysed elsewhere done', async () => {
    const database = await freshDbAsync();
    await database.games.bulkPut([game('has-job', null), game('loaded', null)]);
    for (const id of ['has-job', 'loaded']) {
      const g = (await database.games.get(id))!;
      await analyseGame({ game: g, profile: 'deep', engine: fakeEngine(), database });
    }
    await database.jobs.put(job('has-job', 'fast', { status: 'done' }));
    const read: string[] = [];
    database.analyses.hook('reading', (a) => {
      read.push(a.gameId);
      return a;
    });
    await ensureJobs(database);
    expect(read).toEqual(['loaded']);
    expect(await database.jobs.get(jobId('loaded', 'deep'))).toMatchObject({ status: 'done' });
  });

  it('keeps the place of a game that is opened at the same moment', async () => {
    const database = await freshDbAsync();
    const opened = game('opened', '2020-01-01T00:00:00.000Z');
    await database.games.bulkPut([opened, game('newest', '2026-12-01T00:00:00.000Z')]);
    // Asked for just after ensureJobs read the jobs table.
    const toArray = database.jobs.toArray.bind(database.jobs);
    let asked: Promise<unknown> | undefined;
    vi.spyOn(database.jobs, 'toArray').mockImplementationOnce((() =>
      toArray().then((jobs) => {
        asked = Dexie.ignoreTransaction(() => enqueueOpened(opened, 'fast', database));
        return jobs;
      })) as typeof database.jobs.toArray);
    await ensureJobs(database);
    await asked;
    expect((await nextJob(database))?.gameId).toBe('opened');
  });
});

/** A job as the queue saves it. */
function job(
  gameId: string,
  profile: AnalysisJob['profile'],
  extra: Partial<AnalysisJob> = {},
): AnalysisJob {
  return {
    id: jobId(gameId, profile),
    gameId,
    profile,
    status: 'queued',
    priority: 0,
    kind: 'full',
    queuedAt: '2026-12-14T00:00:00.000Z',
    attempts: 0,
    ...extra,
  };
}

describe('enqueueOpened', () => {
  it('asks again when the job is done but no analysis at this level is complete', async () => {
    const database = await freshDbAsync();
    const g = game('g', null);
    await database.games.put(g);
    // As a transfer file left it: analysed deeply elsewhere, and the job here marked done.
    await analyseGame({ game: g, profile: 'deep', engine: fakeEngine(), database });
    await database.jobs.put(job('g', 'balanced', { status: 'done', attempts: 2 }));
    expect(await enqueueOpened(g, 'balanced', database)).toBeGreaterThan(0);
    expect(await database.jobs.get(jobId('g', 'balanced'))).toMatchObject({
      status: 'queued',
      attempts: 0,
    });
  });

  it('asks for nothing when the analysis is complete, so the running job is not disturbed', async () => {
    const database = await freshDbAsync();
    const g = game('g', null);
    await database.games.put(g);
    await analyseGame({ game: g, profile: 'deep', engine: fakeEngine(), database });
    expect(await enqueueOpened(g, 'deep', database)).toBeUndefined();
    expect((await database.jobs.get(jobId('g', 'deep')))?.status).toBe('done');
  });
});

describe('tidyJobs', () => {
  it('drops the Balanced job older versions added, and keeps one the user asked for', async () => {
    const database = await freshDbAsync('fast');
    const opened = 1e12 + 1e12; // the priority of opened games: 1e12 and the time
    await database.jobs.bulkPut([
      job('old-bug', 'balanced', { priority: opened }),
      job('old-bug', 'fast', { priority: opened + 40 }),
      job('chosen', 'fast', { priority: opened }),
      job('chosen', 'balanced', { priority: opened + 3000 }),
    ]);
    await tidyJobs(database);
    expect((await database.jobs.toArray()).map((j) => j.id).sort()).toEqual(
      [jobId('chosen', 'balanced'), jobId('chosen', 'fast'), jobId('old-bug', 'fast')].sort(),
    );
  });

  it('gives a failed job another try, up to a limit', async () => {
    const database = await freshDbAsync();
    await database.jobs.bulkPut([
      job('a', 'fast', { status: 'failed', attempts: MAX_ATTEMPTS }),
      job('b', 'fast', { status: 'failed', attempts: MAX_ATTEMPTS_EVER }),
    ]);
    await tidyJobs(database);
    expect((await database.jobs.get(jobId('a', 'fast')))?.status).toBe('queued');
    expect((await database.jobs.get(jobId('b', 'fast')))?.status).toBe('failed');
  });
});

describe('QueueRunner', () => {
  it('analyses every game and marks the jobs done', async () => {
    const database = await freshDbAsync();
    await database.games.bulkPut([game('a', '2026-01-01T00:00:00.000Z'), game('b', null)]);
    runner(database).start();
    await vi.waitFor(async () => {
      expect(await queueCounts(database)).toEqual({ done: 2, total: 2, pending: 0 });
    });
    expect((await database.jobs.get(jobId('a', 'fast')))?.status).toBe('done');
  });

  it('puts an opened game first, at the level chosen for it', async () => {
    const database = await freshDbAsync();
    await database.games.bulkPut([
      game('newest', '2026-12-01T00:00:00.000Z'),
      game('opened', '2020-01-01T00:00:00.000Z'),
    ]);
    await ensureJobs(database);
    await enqueueOpened((await database.games.get('opened'))!, 'balanced', database);
    expect((await nextJob(database))?.id).toBe(jobId('opened', 'balanced'));

    const finished: string[] = [];
    database.jobs.hook('updating', (change, key) => {
      if ((change as { status?: string }).status === 'done') finished.push(String(key));
    });
    runner(database).start();
    await vi.waitFor(() => expect(finished).toHaveLength(2));
    // The opened game at its level, then the background at the app level (Fast here).
    // The opened game's own background job is dropped: it is analysed already.
    expect(finished).toEqual([jobId('opened', 'balanced'), jobId('newest', 'fast')]);
    expect(await database.jobs.get(jobId('opened', 'fast'))).toBeUndefined();
    expect(await queueCounts(database)).toEqual({ done: 2, total: 2, pending: 0 });
    expect((await findAnalysis('opened', 'balanced', database))?.status).toBe('complete');
  });

  it('moves waiting jobs to a new app level, and keeps games already analysed', async () => {
    const database = await freshDbAsync('fast');
    await database.games.bulkPut([game('a', '2026-01-01T00:00:00.000Z'), game('b', null)]);
    await ensureJobs(database);
    await database.jobs.update(jobId('b', 'fast'), { status: 'done' });
    await saveProfile({ settings: { ...DEFAULT_SETTINGS, analysisProfile: 'deep' } }, database);
    await ensureJobs(database);
    const ids = (await database.jobs.toArray()).map((j) => `${j.id}:${j.status}`).sort();
    expect(ids).toEqual([`${jobId('a', 'deep')}:queued`, `${jobId('b', 'fast')}:done`]);
    expect(await queueCounts(database)).toEqual({ done: 1, total: 2, pending: 1 });
  });

  it(`marks a job failed after ${MAX_ATTEMPTS} failed attempts`, async () => {
    const database = await freshDbAsync();
    await database.games.put(game('bad', null));
    runner(database, fakeEngine({ fail: 'games' })).start();
    await vi.waitFor(async () => {
      expect((await database.jobs.get(jobId('bad', 'fast')))?.status).toBe('failed');
    });
    const job = await database.jobs.get(jobId('bad', 'fast'));
    expect(job).toMatchObject({ attempts: MAX_ATTEMPTS, lastError: 'engine crashed' });
  });

  it('pauses: the running job goes back to the queue without counting a try', async () => {
    const database = await freshDbAsync();
    await database.games.put(game('g', null, { pgnOriginal: '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *' }));
    // An engine that answers the first position, then waits until released (or aborted),
    // so the pause always lands in the middle of the job, however fast the machine is.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const quick = fakeEngine();
    let searches = 0;
    const engine = {
      engineId: quick.engineId,
      async analyse(fen: string, o: AnalyseOptions) {
        if (++searches > 1) {
          await Promise.race([
            gate,
            new Promise((_, reject) =>
              o.signal?.addEventListener('abort', () => reject(new AbortError())),
            ),
          ]);
        }
        return quick.analyse(fen, o);
      },
    };
    const r = runner(database, engine as ReturnType<typeof fakeEngine>);
    r.start();
    await vi.waitFor(() => expect(queueStore.get().current?.progress?.done).toBe(1));
    r.pause();
    expect(queueStore.get().paused).toBe(true);
    await vi.waitFor(async () => {
      expect(await database.jobs.get(jobId('g', 'fast'))).toMatchObject({
        status: 'queued',
        attempts: 0,
      });
    });
    release();
    r.resume();
    await vi.waitFor(async () => {
      expect((await database.jobs.get(jobId('g', 'fast')))?.status).toBe('done');
    });
  });
});

describe('trouble that is not about one game', () => {
  it('blames no game for an engine that does not work, and goes on when it does', async () => {
    const database = await freshDbAsync();
    await database.games.bulkPut([game('a', null), game('b', null)]);
    const engine = fakeEngine({ fail: true });
    runner(database, engine).start();
    await vi.waitFor(() => expect(queueStore.get().trouble).toBe(true));
    // Long enough for the three tries that used to mark a game failed.
    await new Promise((r) => setTimeout(r, 100));
    for (const j of await database.jobs.toArray()) {
      expect(j.status).not.toBe('failed');
      expect(j.attempts).toBe(0);
    }
    engine.options.fail = false;
    await vi.waitFor(async () => {
      expect(await queueCounts(database)).toEqual({ done: 2, total: 2, pending: 0 });
    });
    expect(queueStore.get().trouble).toBe(false);
  });

  it('goes on after storage errors: reading the next job, and in the middle of a game', async () => {
    const database = await freshDbAsync();
    await database.games.put(game('a', null));
    const closed = () => {
      throw new Dexie.DatabaseClosedError();
    };
    vi.spyOn(database.jobs, 'where').mockImplementationOnce(closed);
    vi.spyOn(database.analyses, 'put').mockImplementationOnce(closed);
    runner(database).start();
    await vi.waitFor(async () => {
      expect(await database.jobs.get(jobId('a', 'fast'))).toMatchObject({
        status: 'done',
        attempts: 0,
      });
    });
  });

  it('stops at once while it waits, and while the engine does not answer', async () => {
    const database = await freshDbAsync();
    await database.games.put(game('a', null));
    const waiting = new QueueRunner({
      database,
      engine: fakeEngine({ fail: true }),
      troubleWaitsMs: [60_000],
    });
    waiting.start();
    await vi.waitFor(() => expect(console.warn).toHaveBeenCalled());
    await waiting.stop();

    let asked = false;
    const stuck = new QueueRunner({
      database,
      engine: {
        ...fakeEngine(),
        engineId: () => {
          asked = true;
          return new Promise<never>(() => undefined);
        },
      },
    });
    stuck.start();
    await vi.waitFor(() => expect(asked).toBe(true));
    await stuck.stop();
    expect((await database.jobs.get(jobId('a', 'fast')))?.status).toBe('queued');
  });
});

describe('between two jobs', () => {
  it('hears a stop pressed while the next job is being read', async () => {
    const database = await freshDbAsync();
    await database.games.put(game('a', null));
    await ensureJobs(database);
    const engine = fakeEngine();
    const r = runner(database, engine);
    // The first thing a job does is read its game: the stop comes just then.
    const get = database.games.get.bind(database.games);
    vi.spyOn(database.games, 'get').mockImplementationOnce(((id: string) => {
      r.pause();
      return get(id);
    }) as typeof database.games.get);
    r.start();
    await vi.waitFor(() => expect(database.games.get).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(engine.calls).toEqual([]);
    expect((await database.jobs.get(jobId('a', 'fast')))?.status).toBe('queued');
  });
});

describe('a game that changes', () => {
  it('uses the color the user chose while the game was being analysed', async () => {
    const database = await freshDbAsync();
    await database.games.put(game('g', null, { userColor: null }));
    const quick = fakeEngine();
    const engine = {
      ...quick,
      async analyse(fen: string, o: AnalyseOptions) {
        if (quick.calls.length === 1) await database.games.update('g', { userColor: 'black' });
        return quick.analyse(fen, o);
      },
    };
    runner(database, engine).start();
    await vi.waitFor(async () => {
      expect((await database.jobs.get(jobId('g', 'fast')))?.status).toBe('done');
    });
    const a = await findAnalysis('g', 'fast', database);
    expect(a?.moves.map((m) => m.isUserMove)).toEqual([false, true, false]);
  });

  it('looks for missing jobs when games come, not on every change of a game', async () => {
    const database = await freshDbAsync();
    await database.games.put(game('a', null));
    const engine = fakeEngine();
    runner(database, engine).start();
    await vi.waitFor(async () => expect((await queueCounts(database)).done).toBe(1));
    await new Promise((r) => setTimeout(r, 30));
    const reads = vi.spyOn(database.jobs, 'toArray'); // ensureJobs reads the whole table
    await database.games.update('a', { white: 'renamed' });
    await new Promise((r) => setTimeout(r, 50));
    expect(reads).not.toHaveBeenCalled();
    await database.games.put(game('b', null));
    await vi.waitFor(async () => expect((await queueCounts(database)).done).toBe(2));
  });
});

describe('stop from another window', () => {
  it('pauses this runner when the other window writes the stop to localStorage', async () => {
    const database = await freshDbAsync();
    const r = runner(database);
    r.start();
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'chess-coach:queue-paused', newValue: '1' }),
    );
    expect(queueStore.get().paused).toBe(true);
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'chess-coach:queue-paused', newValue: null }),
    );
    expect(queueStore.get().paused).toBe(false);
  });
});
