/**
 * One engine for the whole app.
 *
 * Every screen asks this service to analyse a position. Requests wait in a queue and run one at a
 * time. Foreground requests (the game on screen) always go before background ones (the library
 * queue), so the screen never waits for the background.
 *
 * Before each position the hash is cleared ("ucinewgame"). Then the result depends only on the
 * position and the number of nodes, not on what was analysed before: the same game gets the same
 * evals on the phone and on the computer, and after a resume (A0 determinism test).
 */
import type { EngineId, EngineLine, Eval } from '../../model/types';
import { ENGINE_BASE, ENGINE_DIR, ENGINE_FILE, ENGINE_HASH_MB, SEARCH_TIMEOUT_MS } from './config';
import { sideToMove, toWhitePov, UciClient, workerTransport, type UciTransport } from './uci';

export type Priority = 'foreground' | 'background';

export interface PositionResult {
  bestmove: string;
  /** Sorted best first. Evals from White's point of view. */
  lines: EngineLine[];
  depth: number;
}

export interface AnalyseOptions {
  nodes: number;
  multiPv?: number;
  priority?: Priority;
  signal?: AbortSignal;
}

interface Request {
  fen: string;
  nodes: number;
  multiPv: number;
  priority: Priority;
  signal?: AbortSignal;
  resolve: (r: PositionResult) => void;
  reject: (e: unknown) => void;
}

interface Running {
  client: UciClient;
  engine: EngineId;
}

export class AbortError extends Error {
  constructor() {
    super('aborted');
    this.name = 'AbortError';
  }
}

export function isAbort(e: unknown): boolean {
  return e instanceof AbortError;
}

/** Builds a fresh transport each time the engine (re)starts. */
export type TransportFactory = () => UciTransport;

export class EngineService {
  private makeTransport: TransportFactory;
  private timeoutMs: number;
  private running: Promise<Running> | null = null;
  private client: UciClient | null = null;
  private queue: Request[] = [];
  private busy = false;

  constructor(makeTransport: TransportFactory, timeoutMs = SEARCH_TIMEOUT_MS) {
    this.makeTransport = makeTransport;
    this.timeoutMs = timeoutMs;
  }

  /** Starts the engine on first use, and again after it died between two searches. */
  private start(): Promise<Running> {
    if (this.client?.isDead) this.restart();
    if (!this.running) {
      const client = new UciClient(this.makeTransport());
      this.client = client;
      const starting = withTimeout(
        (async () => {
          await client.init({ Hash: ENGINE_HASH_MB });
          // The NNUE net is the default of the EvalFile option ("option name EvalFile … default nn-….nnue").
          const nnueNet =
            client.log.find((l) => l.includes('.nnue'))?.match(/nn-[0-9a-f]+\.nnue/)?.[0] ??
            'unknown';
          return { client, engine: { ...ENGINE_BASE, nnueNet } };
        })(),
        this.timeoutMs,
      );
      this.running = starting;
      starting.catch(() => {
        // A start that failed is forgotten, so the next request tries again.
        if (this.running === starting) this.running = null;
        client.terminate();
      });
    }
    return this.running;
  }

  async engineId(): Promise<EngineId> {
    return (await this.start()).engine;
  }

  analyse(fen: string, options: AnalyseOptions): Promise<PositionResult> {
    const { signal } = options;
    if (signal?.aborted) return Promise.reject(new AbortError());
    return new Promise((resolve, reject) => {
      const request: Request = {
        fen,
        nodes: options.nodes,
        multiPv: options.multiPv ?? 1,
        priority: options.priority ?? 'foreground',
        signal,
        resolve,
        reject,
      };
      signal?.addEventListener('abort', () => {
        const i = this.queue.indexOf(request);
        if (i >= 0) this.queue.splice(i, 1);
        // Also when the search is on: whoever asked goes on at once, and does not wait for the
        // engine to stop (or for the timeout, if it is stuck). The answer is thrown away.
        reject(new AbortError());
      });
      this.queue.push(request);
      void this.pump();
    });
  }

  /** True while the screen is waiting for the engine. The background queue checks it. */
  hasForegroundWork(): boolean {
    return this.queue.some((r) => r.priority === 'foreground');
  }

  private next(): Request | undefined {
    const i = this.queue.findIndex((r) => r.priority === 'foreground');
    return this.queue.splice(i >= 0 ? i : 0, 1)[0];
  }

  private async pump(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      for (let request = this.next(); request; request = this.next()) {
        try {
          request.resolve(await this.search(request));
        } catch (e) {
          request.reject(e);
        }
      }
    } finally {
      this.busy = false;
    }
  }

  private async search(request: Request): Promise<PositionResult> {
    try {
      const { client } = await this.start();
      const r = await withTimeout(
        (async () => {
          await client.newGame();
          return client.analyse(request.fen, request.nodes, request.multiPv, request.signal);
        })(),
        this.timeoutMs,
      );
      if (request.signal?.aborted) throw new AbortError();
      const turn = sideToMove(request.fen);
      const lines: EngineLine[] = r.lines.map((l) => ({
        uciMoves: l.pv,
        eval: toWhitePov(l.score, turn) as Eval,
      }));
      return { bestmove: r.bestmove, lines, depth: r.lines[0]?.depth ?? 0 };
    } catch (e) {
      if (!isAbort(e)) this.restart();
      throw e;
    }
  }

  /** Stops a stuck or crashed engine. The next request starts a new one. */
  private restart() {
    const old = this.running;
    this.running = null;
    this.client = null;
    void old?.then((r) => r.client.terminate()).catch(() => undefined);
  }

  terminate() {
    for (const r of this.queue.splice(0)) r.reject(new AbortError());
    this.restart();
  }
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('engine timeout')), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

let shared: EngineService | null = null;

/** The app's engine: Stockfish lite-single in a Web Worker. */
export function engineService(): EngineService {
  shared ??= new EngineService(() => workerTransport(new Worker(ENGINE_DIR + ENGINE_FILE)));
  return shared;
}
