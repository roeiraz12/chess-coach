/**
 * The analysis queue (spec 8.6). Every job is one game at one level, saved in the `jobs` table,
 * so the queue survives closing the app.
 *
 * - Every library game gets a Fast job: the profile is built on one level for all games.
 *   Background jobs go newest game first.
 * - A game the user opens jumps to the top: first the level from the settings, then Fast.
 * - One runner per device: a Web Lock makes sure only one tab analyses.
 * - A job whose analysis failed 3 times is marked failed and skipped. Closing the app mid-job
 *   is not a failure: the job just runs again next time.
 * - "Stop" pauses the whole queue, on every screen: there is one engine and one stop.
 */
import { liveQuery } from 'dexie';
import { db as defaultDb, type ChessCoachDb } from '../../db/db';
import type { AnalysisJob, AnalysisProfile, Game } from '../../model/types';
import { engineService, isAbort, type EngineService } from '../engine/engineService';
import { analyseGame, findAnalysis, type Progress } from './analyseGame';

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

/**
 * Adds a Fast job for every game that has none. A game already analysed at Fast gets a job that
 * is already done, so the progress counts come from the small jobs table alone.
 */
export async function ensureJobs(database: ChessCoachDb = defaultDb): Promise<number> {
  const games = (await database.games.toArray()).filter(canAnalyse);
  const jobs = new Set(await database.jobs.toCollection().primaryKeys());
  const missing: AnalysisJob[] = [];
  for (const game of games) {
    if (jobs.has(jobId(game.id, 'fast'))) continue;
    const job = newJob(game.id, 'fast', backgroundPriority(game));
    if ((await findAnalysis(game.id, 'fast', database))?.status === 'complete') job.status = 'done';
    missing.push(job);
  }
  await database.jobs.bulkPut(missing);
  return missing.filter((j) => j.status === 'queued').length;
}

/** The opened game goes first: its chosen level, then Fast (unless they are the same). */
export async function enqueueOpened(
  game: Game,
  level: AnalysisProfile,
  database: ChessCoachDb = defaultDb,
): Promise<number | undefined> {
  if (!canAnalyse(game)) return undefined;
  const now = Date.now();
  const wanted: [AnalysisProfile, number][] = [[level, TOP + now + 1]];
  if (level !== 'fast') wanted.push(['fast', TOP + now]);
  await database.transaction('rw', database.jobs, async () => {
    for (const [profile, priority] of wanted) {
      const old = await database.jobs.get(jobId(game.id, profile));
      if (old?.status === 'done') continue;
      // Opening again gives a failed job a fresh start.
      await database.jobs.put({
        ...(old ?? newJob(game.id, profile, priority)),
        priority,
        status: old?.status === 'running' ? 'running' : 'queued',
        attempts: old?.status === 'failed' ? 0 : (old?.attempts ?? 0),
      });
    }
  });
  return wanted[0]![1];
}

/** The next job to run: highest priority first. A job left "running" by a closed app runs again. */
export async function nextJob(
  database: ChessCoachDb = defaultDb,
): Promise<AnalysisJob | undefined> {
  const jobs = await database.jobs.where('status').anyOf('queued', 'running').toArray();
  return jobs.sort((a, b) => b.priority - a.priority)[0];
}

/**
 * Library progress: games analysed at Fast, out of all games that can be analysed, and how many
 * jobs (any level) still wait. Reads only jobs and games, not the analyses, so a screen that
 * watches it does not refresh after every analysed position.
 */
export async function queueCounts(database: ChessCoachDb = defaultDb) {
  const live = new Set((await database.games.toArray()).filter(canAnalyse).map((g) => g.id));
  const jobs = await database.jobs.toArray();
  const fast = jobs.filter((j) => j.profile === 'fast' && live.has(j.gameId));
  return {
    done: fast.filter((j) => j.status === 'done').length,
    total: live.size,
    pending: jobs.filter((j) => j.status === 'queued' || j.status === 'running').length,
  };
}

/** Ids of games analysed at Fast (for the "analysed" mark in the library). */
export async function analysedGameIds(database: ChessCoachDb = defaultDb): Promise<Set<string>> {
  const done = await database.jobs.where('status').equals('done').toArray();
  return new Set(done.filter((j) => j.profile === 'fast').map((j) => j.gameId));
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
    // New or restored games → new Fast jobs.
    const sub = liveQuery(() => this.database.games.count()).subscribe({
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
