/**
 * The analysis queue (spec 8.6). Every job is one game at one level, saved in the `jobs` table,
 * so the queue survives closing the app.
 *
 * - One level for the whole app, from the settings (the owner's decision, 2026-12-14; the spec
 *   had Fast in the background). Every game is analysed once, newest game first. A game that
 *   already has a complete analysis at any level is not analysed again when the level changes.
 * - A game the user opens jumps to the top, at the level chosen for it (▼▲ on the game screen).
 * - One runner per device: a Web Lock makes sure only one tab analyses.
 * - A job whose analysis failed 3 times is marked failed and skipped; every later start of the
 *   app gives it one more try, up to 10 in all. Closing the app mid-job is not a failure: the
 *   job just runs again next time.
 * - Trouble that is not about one game (the engine does not start, the storage fails) counts
 *   against no game: the queue waits, longer each time, and tries again.
 * - "Stop" pauses the whole queue, on every screen: there is one engine and one stop.
 */
import { INITIAL_FEN } from 'chessops/fen';
import { Dexie, liveQuery } from 'dexie';
import { db as defaultDb, getProfile, type ChessCoachDb } from '../../db/db';
import type { AnalysisJob, AnalysisProfile, Game } from '../../model/types';
import { AbortError, engineService, isAbort, type EngineService } from '../engine/engineService';
import { loadBook } from '../openings/openings';
import { analyseGame, type Progress } from './analyseGame';
import { regradeGame } from './regrade';

export const MAX_ATTEMPTS = 3;
/** With the one more try at every start of the app: after this many, only opening the game helps. */
export const MAX_ATTEMPTS_EVER = 10;
/** The waits after general trouble; the last one repeats. Few enough tries to spare the battery. */
const TROUBLE_WAITS_MS = [2_000, 15_000, 60_000, 300_000];
/** The screens hear of the trouble from this try on: the first may pass by itself. */
const TROUBLE_SHOWN_FROM = 2;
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
 * One transaction: a game opened at the same moment must not lose its place at the top.
 */
export async function ensureJobs(database: ChessCoachDb = defaultDb): Promise<number> {
  const { games, jobs, analyses, settings } = database;
  return database.transaction('rw', games, jobs, analyses, settings, async () => {
    const level = await appLevel(database);
    const all = await jobs.toArray();
    const stale = all.filter(
      (j) => j.status === 'queued' && j.priority < TOP && j.profile !== level,
    );
    await jobs.bulkDelete(stale.map((j) => j.id));
    const staleIds = new Set(stale.map((j) => j.id));
    const hasJob = new Set(all.filter((j) => !staleIds.has(j.id)).map((j) => j.gameId));
    const without = (await games.toArray()).filter((g) => canAnalyse(g) && !hasJob.has(g.id));
    if (without.length === 0) return 0;

    // Analyses are big: only those of games without a job are read, one at a time.
    const complete = new Map<string, AnalysisProfile>();
    await analyses
      .where('gameId')
      .anyOf(without.map((g) => g.id))
      .each((a) => {
        if (a.status === 'complete') complete.set(a.gameId, a.profile);
      });
    const missing = without.map((game) => {
      const done = complete.get(game.id);
      const job = newJob(game.id, done ?? level, backgroundPriority(game));
      if (done) job.status = 'done';
      return job;
    });
    await jobs.bulkPut(missing);
    return missing.filter((j) => j.status === 'queued').length;
  });
}

/**
 * Once at every start of the app:
 * - Failed jobs get one more try (what failed may work today), up to MAX_ATTEMPTS_EVER.
 * - Older versions asked for Balanced before they knew the level in the settings: a waiting
 *   Balanced job, put in just before the same game's job at that level, is not wanted. (One the
 *   user chose with ▼▲ came after it.)
 */
export async function tidyJobs(database: ChessCoachDb = defaultDb): Promise<void> {
  await database.transaction('rw', database.jobs, database.settings, async () => {
    const level = await appLevel(database);
    const jobs = await database.jobs.toArray();
    const failed = jobs.filter((j) => j.status === 'failed' && j.attempts < MAX_ATTEMPTS_EVER);
    await database.jobs.bulkPut(failed.map((j) => ({ ...j, status: 'queued' as const })));

    if (level === 'balanced') return;
    const atLevel = new Map(jobs.filter((j) => j.profile === level).map((j) => [j.gameId, j]));
    const unwanted = jobs.filter((j) => {
      if (j.profile !== 'balanced' || j.priority < TOP) return false;
      if (j.status !== 'queued' && j.status !== 'running') return false; // none runs yet at a start
      const after = (atLevel.get(j.gameId)?.priority ?? 0) - j.priority;
      return after >= 0 && after < 5_000;
    });
    await database.jobs.bulkDelete(unwanted.map((j) => j.id));
  });
}

/**
 * The opened game goes first, at the level chosen for it. Returns its priority, or undefined
 * when there is nothing to analyse. A finished job counts only with a complete analysis at this
 * level: a transfer file, for one, could finish jobs whose analysis was at another level.
 */
export async function enqueueOpened(
  game: Game,
  level: AnalysisProfile,
  database: ChessCoachDb = defaultDb,
): Promise<number | undefined> {
  if (!canAnalyse(game)) return undefined;
  const priority = TOP + Date.now();
  return database.transaction('rw', database.jobs, database.analyses, async () => {
    const old = await database.jobs.get(jobId(game.id, level));
    const complete = await database.analyses
      .where({ gameId: game.id, profile: level })
      .filter((a) => a.status === 'complete')
      .count();
    if (complete > 0) {
      if (old?.status !== 'done') {
        await database.jobs.put({ ...(old ?? newJob(game.id, level, priority)), status: 'done' });
      }
      return undefined;
    }
    // Opening again gives a failed job a fresh start.
    const fresh = old?.status === 'failed' || old?.status === 'done';
    await database.jobs.put({
      ...(old ?? newJob(game.id, level, priority)),
      priority,
      status: old?.status === 'running' ? 'running' : 'queued',
      attempts: fresh ? 0 : (old?.attempts ?? 0),
    });
    return priority;
  });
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
  /** The engine does not start, or the storage fails: nothing is analysed for now. */
  trouble: boolean;
}

const PAUSED_KEY = 'chess-coach:queue-paused';

function readPaused(): boolean {
  try {
    return localStorage.getItem(PAUSED_KEY) === '1';
  } catch {
    return false;
  }
}

let state: QueueState = { paused: readPaused(), current: null, trouble: false };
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

/** Trouble that is not about the game being analysed. */
class GeneralTrouble extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = 'GeneralTrouble';
  }
}

/** The work, or an AbortError as soon as the signal says stop. */
function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new AbortError());
    if (signal.aborted) abort();
    signal.addEventListener('abort', abort);
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

export interface RunnerOptions {
  database?: ChessCoachDb;
  engine?: Pick<EngineService, 'engineId' | 'analyse'>;
  /** Web Locks: one tab analyses. Absent (tests, old browsers): run without a lock. */
  locks?: LockManager;
  /** Waits after general trouble (tests use short ones). */
  troubleWaitsMs?: number[];
}

/**
 * Runs jobs one after another while the app is open and not paused.
 * Wakes up when games are added or a game is opened.
 */
export class QueueRunner {
  private database: ChessCoachDb;
  private engine: Pick<EngineService, 'engineId' | 'analyse'>;
  private locks?: LockManager;
  private troubleWaitsMs: number[];
  /** General troubles in a row, since something last worked. */
  private troubles = 0;
  /** The games or the level changed: jobs may be missing. */
  private checkJobs = true;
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
    this.troubleWaitsMs = options.troubleWaitsMs ?? TROUBLE_WAITS_MS;
  }

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    this.checkJobs = true;
    // New or restored games, or a new level in the settings → jobs. The query runs after every
    // write to a game (a name, an accuracy): only a change in which games there are counts.
    let seen: string | undefined;
    const sub = liveQuery(async () => {
      const ids = (await this.database.games.toArray()).filter(canAnalyse).map((g) => g.id);
      return `${await appLevel(this.database)} ${ids.join(' ')}`;
    }).subscribe({
      next: (now) => {
        if (now === seen) return;
        seen = now;
        this.checkJobs = true;
        this.signal();
      },
      error: () => undefined,
    });
    // The app may be open twice (a browser tab and the installed app). Only one window runs the
    // queue (the lock), so a stop pressed in the other window arrives here through localStorage.
    const onStorage = (e: StorageEvent) => {
      if (e.key === PAUSED_KEY) this.applyPaused(e.newValue === '1');
    };
    const hasWindow = typeof window !== 'undefined';
    // The engine's file may load now.
    const onOnline = () => {
      if (this.troubles > 0) this.signal();
    };
    if (hasWindow) window.addEventListener('storage', onStorage);
    if (hasWindow) window.addEventListener('online', onOnline);
    const waitForLock = new AbortController();
    this.unsubscribe = () => {
      waitForLock.abort(); // stop() must not wait for the window that runs the queue
      sub.unsubscribe();
      if (hasWindow) window.removeEventListener('storage', onStorage);
      if (hasWindow) window.removeEventListener('online', onOnline);
    };
    const run = () => this.loop();
    this.loopDone = this.locks
      ? this.locks.request('chess-coach-analysis', { signal: waitForLock.signal }, run).then(
          () => undefined,
          () => undefined,
        )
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

  /** Goes on after a stop, or tries again now after trouble. */
  resume() {
    this.clearTrouble();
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
   * Waits for a wake-up, or for the time to pass. A wake-up that came while the loop was busy
   * (reading the next job) is remembered in `woken`, so it is not lost.
   */
  private sleep(ms?: number): Promise<void> {
    if (this.woken || this.stopped) {
      this.woken = false;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const timer = ms === undefined ? undefined : setTimeout(() => this.wake?.(), ms);
      this.wake = () => {
        clearTimeout(timer);
        this.wake = null;
        resolve();
      };
    });
  }

  private signal() {
    if (this.wake) this.wake();
    else this.woken = true;
  }

  private clearTrouble() {
    this.troubles = 0;
    if (state.trouble) setState({ trouble: false });
  }

  /**
   * Never ends by an error: whatever goes wrong here is not about one game (runJob deals with
   * those), so the loop waits and goes on. Otherwise one storage error would stop the queue
   * until the app is reloaded.
   */
  private async loop(): Promise<void> {
    let tidy = false;
    while (!this.stopped) {
      this.woken = false;
      try {
        if (!tidy) {
          await tidyJobs(this.database);
          tidy = true;
        }
        if (this.checkJobs) {
          this.checkJobs = false;
          await ensureJobs(this.database).catch((e: unknown) => {
            this.checkJobs = true;
            throw e;
          });
        }
        const job = state.paused ? undefined : await nextJob(this.database);
        // A stop, or a game opened, while the next job was read: look again.
        if (this.woken || this.stopped || (job && state.paused)) continue;
        if (!job) {
          if (!state.paused) this.clearTrouble(); // the storage answers, and nothing waits
          await this.sleep();
          continue;
        }
        await this.runJob(job);
      } catch (e) {
        console.warn('analysis queue: trouble, waiting', e);
        const waits = this.troubleWaitsMs;
        const wait = waits[Math.min(this.troubles, waits.length - 1)];
        this.troubles++;
        if (this.troubles >= TROUBLE_SHOWN_FROM) setState({ trouble: true });
        await this.sleep(wait);
      }
    }
  }

  /**
   * Runs one job. Throws only for general trouble; what is about this game is written on the job.
   */
  private async runJob(job: AnalysisJob) {
    const { database } = this;
    // Before the first await: a stop or a more urgent game that comes from here on is heard.
    const controller = new AbortController();
    const { signal } = controller;
    this.currentAbort = controller;
    this.currentPriority = job.priority;
    let engineFailed = false;
    try {
      const game = await database.games.get(job.gameId);
      if (!game || !canAnalyse(game)) {
        await database.jobs.delete(job.id);
        return;
      }
      // Only a real error counts as a try: closing the app mid-job just runs it again.
      await database.jobs.update(job.id, {
        status: 'running',
        startedAt: new Date().toISOString(),
      });
      setState({ current: { gameId: game.id, profile: job.profile, progress: null } });
      /** The engine must start and the book must load for any game at all. */
      const needed = <T>(work: Promise<T>) =>
        abortable(work, signal).catch((e: unknown) => {
          throw isAbort(e) ? e : new GeneralTrouble(e);
        });
      await needed(loadBook());
      await analyseGame({
        game,
        profile: job.profile,
        engine: {
          engineId: () => needed(this.engine.engineId()),
          analyse: (fen, options) =>
            this.engine.analyse(fen, options).catch((e: unknown) => {
              engineFailed = !isAbort(e);
              throw e;
            }),
        },
        // Opened games are what the screen waits for.
        priority: job.priority >= TOP ? 'foreground' : 'background',
        signal,
        database,
        onProgress: (progress) => {
          this.clearTrouble(); // a position was analysed and saved: all works
          setState({ current: { gameId: game.id, profile: job.profile, progress } });
          // The user said which color was theirs, or deleted the game: start again from the
          // saved positions with the game as it is now.
          void database.games.get(game.id).then(
            (now) => {
              if (!now || !canAnalyse(now) || now.userColor !== game.userColor) controller.abort();
            },
            () => undefined, // the next save meets the same error
          );
        },
      });
      // The same, during the last position.
      const now = await database.games.get(game.id);
      if (now && now.userColor !== game.userColor) await regradeGame(game.id, database);
      await database.jobs.update(job.id, { status: 'done', finishedAt: new Date().toISOString() });
      // The game is analysed: a waiting background job at another level is no longer needed.
      await database.jobs
        .where('gameId')
        .equals(game.id)
        .filter((j) => j.status === 'queued' && j.priority < TOP)
        .delete();
    } catch (e) {
      const general = !isAbort(e) && (await this.isGeneral(e, engineFailed, signal));
      if (general || isAbort(e) || signal.aborted) {
        // Paused, overtaken, or nothing to do with this game: back in the queue.
        await database.jobs.update(job.id, { status: 'queued' });
        if (general) throw e;
      } else {
        this.clearTrouble(); // only this game fails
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

  /** Is the error about more than this game? An engine that failed is tried on the start position. */
  private async isGeneral(e: unknown, engineFailed: boolean, signal: AbortSignal) {
    if (e instanceof GeneralTrouble || e instanceof Dexie.DexieError) return true;
    if (!engineFailed) return false;
    try {
      await this.engine.analyse(INITIAL_FEN, { nodes: 1, priority: 'background', signal });
      return false;
    } catch (again) {
      return !isAbort(again);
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
