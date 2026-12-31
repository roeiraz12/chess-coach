/**
 * A small UCI client for Stockfish. It has no imports, so the same file runs in the browser
 * (engine in a Web Worker) and in Node scripts (engine required directly).
 *
 * UCI is a text protocol: we send lines like "go nodes 100000" and the engine answers with
 * lines like "info depth 12 ... score cp 34 ... pv e2e4 e7e5" and finally "bestmove e2e4".
 */

/** Score as the engine reports it: from the point of view of the side to move. */
export interface UciScore {
  kind: 'cp' | 'mate';
  value: number;
}

/** Same shape as Eval in src/model/types.ts: always from White's point of view. */
export interface WhiteEval {
  kind: 'cp' | 'mate';
  value: number;
}

export interface InfoLine {
  depth: number;
  multipv: number;
  score: UciScore;
  bound?: 'lower' | 'upper';
  nodes: number;
  nps: number;
  timeMs: number;
  pv: string[];
}

export function parseInfo(line: string): InfoLine | null {
  if (!line.startsWith('info ') || !line.includes(' score ')) return null;
  const tokens = line.split(' ');
  const info: InfoLine = {
    depth: 0,
    multipv: 1,
    score: { kind: 'cp', value: 0 },
    nodes: 0,
    nps: 0,
    timeMs: 0,
    pv: [],
  };
  for (let i = 1; i < tokens.length; i++) {
    const token = tokens[i];
    const next = tokens[i + 1] ?? '';
    switch (token) {
      case 'depth':
        info.depth = Number(next);
        i++;
        break;
      case 'multipv':
        info.multipv = Number(next);
        i++;
        break;
      case 'score':
        info.score = { kind: next === 'mate' ? 'mate' : 'cp', value: Number(tokens[i + 2]) };
        i += 2;
        break;
      case 'lowerbound':
        info.bound = 'lower';
        break;
      case 'upperbound':
        info.bound = 'upper';
        break;
      case 'nodes':
        info.nodes = Number(next);
        i++;
        break;
      case 'nps':
        info.nps = Number(next);
        i++;
        break;
      case 'time':
        info.timeMs = Number(next);
        i++;
        break;
      case 'pv':
        info.pv = tokens.slice(i + 1).filter(Boolean);
        i = tokens.length;
        break;
    }
  }
  return info;
}

export function parseBestMove(line: string): string | null {
  const match = /^bestmove (\S+)/.exec(line);
  return match ? (match[1] ?? null) : null;
}

/** The side to move is the second field of a FEN ("w" or "b"). */
export function sideToMove(fen: string): 'w' | 'b' {
  return fen.split(' ')[1] === 'b' ? 'b' : 'w';
}

export function toWhitePov(score: UciScore, turn: 'w' | 'b'): WhiteEval {
  return turn === 'w' ? { ...score } : { kind: score.kind, value: -score.value };
}

/**
 * Win% for White, 0–100, from the formula on lichess.org/page/accuracy.
 * Mate scores count as a very large advantage. (Verified against the page again in A3.)
 */
export function winPct(ev: WhiteEval): number {
  const cp =
    ev.kind === 'mate' ? (ev.value > 0 ? 1000 : -1000) : Math.max(-1000, Math.min(1000, ev.value));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

// ---------------------------------------------------------------------------

/** Whatever carries text lines to and from the engine (Worker in the browser, a function in Node). */
export interface UciTransport {
  send(command: string): void;
  onLine(listener: (line: string) => void): void;
  /** The engine died (its file did not load, or it crashed): no more lines will come. */
  onError?(listener: (error: Error) => void): void;
  terminate(): void;
}

export interface AnalyseResult {
  bestmove: string;
  lines: InfoLine[]; // sorted by multipv, the last report for each
  wallMs: number;
}

/** Sends commands one at a time and waits for the matching answer. One search at a time. */
export class UciClient {
  private listeners = new Set<(line: string) => void>();
  /** Rejects for everything that waits for an answer now. */
  private waiting = new Set<(error: Error) => void>();
  private dead: Error | null = null;
  private multipv = 1;
  readonly log: string[] = [];
  private transport: UciTransport;

  constructor(transport: UciTransport) {
    this.transport = transport;
    transport.onLine((line) => {
      if (
        line.startsWith('info string') ||
        line.startsWith('id ') ||
        line.startsWith('option name EvalFile')
      )
        this.log.push(line);
      for (const listener of [...this.listeners]) listener(line);
    });
    transport.onError?.((error) => {
      this.dead ??= error;
      this.listeners.clear();
      for (const reject of [...this.waiting]) reject(error);
      this.waiting.clear();
    });
  }

  /** True after the engine died: this client will not answer again. */
  get isDead(): boolean {
    return this.dead !== null;
  }

  private waitFor(predicate: (line: string) => boolean): Promise<string> {
    if (this.dead) return Promise.reject(this.dead);
    return new Promise((resolve, reject) => {
      const listener = (line: string) => {
        if (predicate(line)) {
          this.listeners.delete(listener);
          this.waiting.delete(reject);
          resolve(line);
        }
      };
      this.listeners.add(listener);
      this.waiting.add(reject);
    });
  }

  send(command: string) {
    this.transport.send(command);
  }

  async init(options: Record<string, string | number> = {}): Promise<void> {
    const uciok = this.waitFor((l) => l === 'uciok');
    this.send('uci');
    await uciok;
    for (const [name, value] of Object.entries(options)) {
      this.send(`setoption name ${name} value ${value}`);
    }
    await this.isReady();
  }

  async isReady(): Promise<void> {
    const ready = this.waitFor((l) => l === 'readyok');
    this.send('isready');
    await ready;
  }

  async newGame(): Promise<void> {
    this.send('ucinewgame');
    await this.isReady();
  }

  async setOption(name: string, value: string | number): Promise<void> {
    this.send(`setoption name ${name} value ${value}`);
    await this.isReady();
  }

  /**
   * `signal` ends the search early ("stop"): the engine then answers with what it has so far, so
   * the result of an aborted search must be thrown away.
   */
  async analyse(
    fen: string,
    nodes: number,
    multipv = 1,
    signal?: AbortSignal,
  ): Promise<AnalyseResult> {
    if (multipv !== this.multipv) {
      await this.setOption('MultiPV', multipv);
      this.multipv = multipv;
    }
    if (signal?.aborted) return { bestmove: '(none)', lines: [], wallMs: 0 };
    const latest = new Map<number, InfoLine>();
    const onInfo = (line: string) => {
      const info = parseInfo(line);
      if (info) latest.set(info.multipv, info);
    };
    this.listeners.add(onInfo);
    const done = this.waitFor((l) => l.startsWith('bestmove'));
    const start = performance.now();
    this.send(`position fen ${fen}`);
    this.send(`go nodes ${nodes}`);
    const stop = () => this.send('stop');
    signal?.addEventListener('abort', stop);
    const bestLine = await done.finally(() => signal?.removeEventListener('abort', stop));
    const wallMs = performance.now() - start;
    this.listeners.delete(onInfo);
    return {
      bestmove: parseBestMove(bestLine) ?? '(none)',
      lines: [...latest.values()].sort((a, b) => a.multipv - b.multipv),
      wallMs,
    };
  }

  terminate() {
    this.transport.terminate();
  }
}

/** Transport for the browser: the engine .js file runs as a classic Web Worker. */
export function workerTransport(worker: Worker): UciTransport {
  return {
    send: (command) => worker.postMessage(command),
    onLine: (listener) => {
      worker.onmessage = (event: MessageEvent<string>) => {
        for (const line of String(event.data).split('\n')) if (line) listener(line);
      };
    },
    onError: (listener) => {
      worker.onerror = (event) => listener(new Error(event.message || 'engine crashed'));
      worker.onmessageerror = () => listener(new Error('engine sent an unreadable message'));
    },
    terminate: () => worker.terminate(),
  };
}
