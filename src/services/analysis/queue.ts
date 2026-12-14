/**
 * The analysis queue (spec 8.6). Every job is one game at one level, saved in the `jobs` table,
 * so the queue survives closing the app.
 *
 * - One level for the whole app, from the settings (the owner's decision, 2026-12-14; the spec
 *   had Fast in the background). Every game is analysed once, newest game first. A game that
 *   already has a complete analysis at any level is not analysed again when the level changes.
 * - A game the user opens jumps to the top, at the level chosen for it (▼▲ on the game screen).
 * - One runner per device: a Web Lock makes sure only one tab analyses.
 * - A job whose analysis failed 3 times is marked failed and skipped. Closing the app mid-job
 *   is not a failure: the job just runs again next time.
 * - "Stop" pauses the whole queue, on every screen: there is one engine and one stop.
 */
import { liveQuery } from 'dexie';
import { db as defaultDb, getProfile, type ChessCoachDb } from '../../db/db';
import type { AnalysisJob, AnalysisProfile, Game } from '../../model/types';
import { engineService, isAbort, type EngineService } from '../engine/engineService';
import { analyseGame, type Progress } from './analyseGame';

export const MAX_ATTEMPTS = 3;
/** Opened games rank above every background job (background priority = game time in seconds). */
const TOP = 1e12;

export const jobId = (gameId: string, profile: AnalysisProfile) => `${gameId}:${profile}`;

const backgroundPriority = (game: Game) => (game.date ? Date.parse(game.date) / 1000 : 0);

const canAnalyse = (game: Game) => game.deletedAt === null && game.variant === 'standard';

function newJob(gameId: string, profile: AnalysisProfile, priority: number): AnalysisJob {
  return {
    id: jobId(gameId, profile),
    gameId,
    profile,
    status: 'queued',
    priority,
    kind: 'full',
    queuedAt: new Date().toISOString(),
    attempts: 0,
  };
}

/** The analysis level for the whole app (settings). */
async function appLevel(database: ChessCoachDb): Promise<AnalysisProfile> {
  return (await getProfile(database)).settings.analysisProfile;
}

/**
 * Gives every game a job. A game with a complete analysis (any level) gets a job that is already
 * done, so the progress counts come from the small jobs table alone. Waiting background jobs of
 * another level (the setting changed) move to the current level.
 */
export async function ensureJobs(database: ChessCoachDb = defaultDb): Promise<number> {
  const level = await appLevel(database);
  const games = (await database.games.toArray()).filter(canAnalyse);
  const jobs = await database.jobs.toArray();

  const stale = jobs.filter(
    (j) => j.status === 'queued' && j.priority < TOP && j.profile !== level,
  );
  await database.jobs.bulkDelete(stale.map((j) => j.id));
  const staleIds = new Set(stale.map((j) => j.id));
  const hasJob = new Set(jobs.filter((j) => !staleIds.has(j.id)).map((j) => j.gameId));

  const complete = new Map<string, AnalysisProfile>();
  for (const a of await database.analyses.filter((x) => x.status === 'complete').toArray()) {
    complete.set(a.gameId, a.profile);
  }

  const missing: AnalysisJob[] = [];
  for (const game of games) {
    if (hasJob.has(game.id)) continue;
    const done = complete.get(game.id);
    const job = newJob(game.id, done ?? level, backgroundPriority(game));
    if (done) job.status = 'done';
    missing.push(job);
  }
  await database.jobs.bulkPut(missing);
  return missing.filter((j) => j.status === 'queued').length;
}

/** The opened game goes first, at the level chosen for it. */
export async function enqueueOpened(
  game: Game,
  level: AnalysisProfile,
  database: ChessCoachDb = defaultDb,
): Promise<number | undefined> {
  if (!canAnalyse(game)) return undefined;
  const priority = TOP + Date.now();
  await database.transaction('rw', database.jobs, async () => {
    const old = await database.jobs.get(jobId(game.id, level));
    if (old?.status === 'done') return;
    // Opening again gives a failed job a fresh start.
    await database.jobs.put({
      ...(old ?? newJob(game.id, level, priority)),
      priority,
      status: old?.status === 'running' ? 'running' : 'queued',
      attempts: old?.status === 'failed' ? 0 : (old?.attempts ?? 0),
    });
  });
  return priority;
}

/** The next job to run: highest priority first. A job left "running" by a closed app runs again. */
export async function nextJob(
  database: ChessCoachDb = defaultDb,
): Promise<AnalysisJob | undefined> {
  const jobs = await database.jobs.where('status').anyOf('queued', 'running').toArray();
  return jobs.sort((a, b) => b.priority - a.priority)[0];
}

/**
 * Library progress: games with a complete analysis, out of all games that can be analysed, and
 * how many jobs still wait. Reads only jobs and games, not the analyses, so a screen that watches
 * it does not refresh after every analysed position.
 */
export async function queueCounts(database: ChessCoachDb = defaultDb) {
  const live = new Set((await database.games.toArray()).filter(canAnalyse).map((g) => g.id));
  const jobs = await database.jobs.toArray();
  const done = new Set(
    jobs.filter((j) => j.status === 'done' && live.has(j.gameId)).map((j) => j.gameId),
  );
  return {
    done: done.size,
    total: live.size,
    pending: jobs.filter((j) => j.status === 'queued' || j.status === 'running').length,
  };
}

/** Ids of games with a complete analysis (for the "analysed" mark in the library). */
export async function analysedGameIds(database: ChessCoachDb = defaultDb): Promise<Set<string>> {
  const done = await database.jobs.where('status').equals('done').toArray();
  return new Set(done.map((j) => j.gameId));
}

// ---------------------------------------------------------------------------
// In-memory state shared with the screens (useSyncExternalStore).

export interface QueueState {
  paused: boolean;
  /** The job the engine works on now, and how far it is. */
  current: { gameId: string; profile: AnalysisProfile; progress: Progress | null } | null;
}

const PAUSED_KEY = 'chess-coach:queue-paused';

function readPaused(): boolean {
  try {
    return localStorage.getItem(PAUSED_KEY) === '1';
  } catch {
    return false;
  }
}

let state: QueueState = { paused: readPaused(), current: null };
const listeners = new Set<() => void>();

function setState(change: Partial<QueueState>) {
  state = { ...state, ...change };
  for (const l of listeners) l();
}

export const queueStore = {
  get: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

// ---------------------------------------------------------------------------

export interface RunnerOptions {
  database?: ChessCoachDb;
  engine?: Pick<EngineService, 'engineId' | 'analyse'>;
  /** Web Locks: one tab analyses. Absent (tests, old browsers): run without a lock. */
  locks?: LockManager;
}

/**
 * Runs jobs one after another while the app is open and not paused.
 * Wakes up when games are added or a game is opened.
 */
export class QueueRunner {
  private database: ChessCoachDb;
  private engine: Pick<EngineService, 'engineId' | 'analyse'>;
  private locks?: LockManager;
  private stopped = true;
  private wake: (() => void) | null = null;
  private woken = false;
  private currentAbort: AbortController | null = null;
  private currentPriority = -Infinity;
  private unsubscribe: (() => void) | null = null;
  private loopDone: Promise<void> = Promise.resolve();

  constructor(options: RunnerOptions = {}) {
    this.database = options.database ?? defaultDb;
    this.engine = options.engine ?? engineService();
    this.locks = options.locks;
  }

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    // New or restored games, or a new level in the settings → jobs.
    const sub = liveQuery(async () => [
      await this.database.games.count(),
      await appLevel(this.database),
    ]).subscribe({
      next: () => void ensureJobs(this.database).then(() => this.poke()),
      error: () => undefined,
    });
    // The app may be open twice (a browser tab and the installed app). Only one window runs the
    // queue (the lock), so a stop pressed in the other window arrives here through localStorage.
    const onStorage = (e: StorageEvent) => {
      if (e.key === PAUSED_KEY) this.applyPaused(e.newValue === '1');
    };
    const hasWindow = typeof window !== 'undefined';
    if (hasWindow) window.addEventListener('storage', onStorage);
    this.unsubscribe = () => {
      sub.unsubscribe();
      if (hasWindow) window.removeEventListener('storage', onStorage);
    };
    const run = () => this.loop();
    this.loopDone = this.locks
      ? this.locks.request('chess-coach-analysis', run).then(() => undefined)
      : run();
  }

  /** Something changed in the queue: wake up, and give way if a more urgent job arrived. */
  poke(newPriority?: number) {
    if (newPriority !== undefined && newPriority > this.currentPriority) {
      this.currentAbort?.abort();
    }
    this.signal();
  }

  /** Pauses the queue in every open window of the app. */
  pause() {
    try {
      localStorage.setItem(PAUSED_KEY, '1');
    } catch {
      // private mode: pause only for this session
    }
    this.applyPaused(true);
  }

  resume() {
    try {
      localStorage.removeItem(PAUSED_KEY);
    } catch {
      // ignore
    }
    this.applyPaused(false);
  }

  private applyPaused(paused: boolean) {
    setState({ paused });
    if (paused) this.currentAbort?.abort();
    else this.signal();
  }

  async stop() {
    this.stopped = true;
    this.unsubscribe?.();
    this.currentAbort?.abort();
    this.signal();
    await this.loopDone;
  }

  /**
   * Waits for a wake-up. A wake-up that came while the loop was busy (reading the next job) is
   * remembered in `woken`, so it is not lost.
   */
  private sleep(): Promise<void> {
    if (this.woken || this.stopped) {
      this.woken = false;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.wake = () => {
        this.wake = null;
        resolve();
      };
    });
  }

  private signal() {
    if (this.wake) this.wake();
    else this.woken = true;
  }

  private async loop(): Promise<void> {
    while (!this.stopped) {
      this.woken = false;
      const job = state.paused ? undefined : await nextJob(this.database);
      if (!job) {
        await this.sleep();
        continue;
      }
      await this.runJob(job);
    }
  }

  private async runJob(job: AnalysisJob) {
    const { database } = this;
    const game = await database.games.get(job.gameId);
    if (!game || !canAnalyse(game)) {
      await database.jobs.delete(job.id);
      return;
    }
    // Only a real error counts as a try: closing the app mid-job just runs it again.
    await database.jobs.update(job.id, { status: 'running', startedAt: new Date().toISOString() });
    const controller = new AbortController();
    this.currentAbort = controller;
    this.currentPriority = job.priority;
    setState({ current: { gameId: game.id, profile: job.profile, progress: null } });
    try {
      await analyseGame({
        game,
        profile: job.profile,
        engine: this.engine,
        // Opened games are what the screen waits for.
        priority: job.priority >= TOP ? 'foreground' : 'background',
        signal: controller.signal,
        database,
        onProgress: (progress) =>
          setState({ current: { gameId: game.id, profile: job.profile, progress } }),
      });
      await database.jobs.update(job.id, { status: 'done', finishedAt: new Date().toISOString() });
      // The game is analysed: a waiting background job at another level is no longer needed.
      await database.jobs
        .where('gameId')
        .equals(game.id)
        .filter((j) => j.status === 'queued' && j.priority < TOP)
        .delete();
    } catch (e) {
      if (isAbort(e)) {
        // Paused or overtaken: back in the queue.
        await database.jobs.update(job.id, { status: 'queued' });
      } else {
        const attempts = job.attempts + 1;
        await database.jobs.update(job.id, {
          attempts,
          status: attempts >= MAX_ATTEMPTS ? 'failed' : 'queued',
          lastError: e instanceof Error ? e.message : String(e),
        });
      }
    } finally {
      this.currentAbort = null;
      this.currentPriority = -Infinity;
      setState({ current: null });
    }
  }
}

let shared: QueueRunner | null = null;

/** The app's queue runner. */
export function queueRunner(): QueueRunner {
  shared ??= new QueueRunner({
    locks: typeof navigator !== 'undefined' ? navigator.locks : undefined,
  });
  return shared;
}
