import { describe, expect, it, vi } from 'vitest';
import { EngineService, isAbort } from './engineService';
import { workerTransport, type UciTransport } from './uci';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

interface FakeOptions {
  /** Never answer "go": simulates a stuck engine. */
  hang?: boolean;
  /** Receives the function that makes this engine crash, as a Worker's error event does. */
  onReady?: (crash: () => void) => void;
}

/** A pretend Stockfish: answers every search with score cp 30 for the side to move. */
function fakeEngine(log: string[], options: FakeOptions = {}): UciTransport {
  let listener: (line: string) => void = () => undefined;
  let multipv = 1;
  let fen = '';
  const reply = (line: string) => queueMicrotask(() => listener(line));
  return {
    send(command) {
      log.push(command);
      if (command === 'uci') {
        reply('id name Stockfish 19 Lite');
        reply('option name EvalFile type string default nn-0123abcd.nnue');
        reply('uciok');
      } else if (command === 'isready') reply('readyok');
      else if (command.startsWith('setoption name MultiPV'))
        multipv = Number(command.split(' ').at(-1));
      else if (command.startsWith('position fen ')) fen = command.slice(13);
      else if (command.startsWith('go') && !options.hang) {
        const best = fen.includes(' w ') ? 'e2e4' : 'e7e5';
        for (let i = 1; i <= multipv; i++) {
          reply(
            `info depth 12 multipv ${i} score cp ${40 - i * 10} nodes 100 nps 1 time 1 pv ${best} g1f3`,
          );
        }
        reply(`bestmove ${best}`);
      }
    },
    onLine(l) {
      listener = l;
    },
    onError(l) {
      options.onReady?.(() => l(new Error('engine crashed')));
    },
    terminate() {
      log.push('(terminated)');
    },
  };
}

describe('EngineService', () => {
  it('reads the engine identity, including the NNUE net', async () => {
    const service = new EngineService(() => fakeEngine([]));
    expect(await service.engineId()).toEqual({
      name: 'stockfish',
      version: '19.0.1',
      build: 'lite-single',
      nnueNet: 'nn-0123abcd.nnue',
    });
  });

  it('returns lines from White’s point of view, best first', async () => {
    const service = new EngineService(() => fakeEngine([]));
    const white = await service.analyse(START, { nodes: 1000 });
    expect(white.bestmove).toBe('e2e4');
    expect(white.lines[0]?.eval).toEqual({ kind: 'cp', value: 30 });
    const black = await service.analyse(AFTER_E4, { nodes: 1000, multiPv: 3 });
    expect(black.lines.map((l) => l.eval.value)).toEqual([-30, -20, -10]);
    expect(black.lines[0]?.uciMoves).toEqual(['e7e5', 'g1f3']);
  });

  it('clears the hash before every position and sends the node count', async () => {
    const log: string[] = [];
    const service = new EngineService(() => fakeEngine(log));
    await service.analyse(START, { nodes: 200_000 });
    await service.analyse(START, { nodes: 200_000 });
    expect(log.filter((c) => c === 'ucinewgame')).toHaveLength(2);
    expect(log).toContain('go nodes 200000');
  });

  it('runs foreground requests before waiting background ones', async () => {
    const log: string[] = [];
    const service = new EngineService(() => fakeEngine(log));
    const order: string[] = [];
    const jobs = [
      service.analyse(START, { nodes: 1, priority: 'background' }).then(() => order.push('bg1')),
      service.analyse(START, { nodes: 2, priority: 'background' }).then(() => order.push('bg2')),
      service.analyse(START, { nodes: 3, priority: 'foreground' }).then(() => order.push('fg')),
    ];
    expect(service.hasForegroundWork()).toBe(true);
    await Promise.all(jobs);
    // bg1 was already taken when the others arrived; fg jumps over bg2.
    expect(order).toEqual(['bg1', 'fg', 'bg2']);
  });

  it('drops a waiting request when it is aborted', async () => {
    const service = new EngineService(() => fakeEngine([]));
    const controller = new AbortController();
    const first = service.analyse(START, { nodes: 1 });
    const second = service.analyse(START, { nodes: 1, signal: controller.signal });
    controller.abort();
    await expect(first).resolves.toBeDefined();
    await expect(second).rejects.toSatisfy(isAbort);
  });

  it('restarts a stuck engine after the timeout', async () => {
    const log: string[] = [];
    let starts = 0;
    const service = new EngineService(() => {
      starts++;
      return fakeEngine(log, { hang: starts === 1 });
    }, 50);
    await expect(service.analyse(START, { nodes: 1 })).rejects.toThrow('engine timeout');
    expect(log).toContain('(terminated)');
    await expect(service.analyse(START, { nodes: 1 })).resolves.toBeDefined();
    expect(starts).toBe(2);
  });

  it('fails a search at once when the engine crashes, and starts a new engine for the next', async () => {
    const crash: (() => void)[] = [];
    const log: string[] = [];
    // The first engine never answers; the timeout is the real one (2 minutes).
    const service = new EngineService(() =>
      fakeEngine(log, { hang: crash.length === 0, onReady: (c) => crash.push(c) }),
    );
    const search = service.analyse(START, { nodes: 1 });
    await vi.waitFor(() => expect(log).toContain('go nodes 1'));
    crash[0]!();
    await expect(search).rejects.toThrow('engine crashed');
    await expect(service.analyse(START, { nodes: 1 })).resolves.toBeDefined();
    expect(crash).toHaveLength(2);
  });

  it('starts a new engine when the old one died between two searches', async () => {
    const crash: (() => void)[] = [];
    const service = new EngineService(() => fakeEngine([], { onReady: (c) => crash.push(c) }));
    await service.analyse(START, { nodes: 1 });
    crash[0]!();
    await expect(service.analyse(START, { nodes: 1 })).resolves.toBeDefined();
    expect(crash).toHaveLength(2);
  });

  it('lets go of a running search at once when it is aborted', async () => {
    const log: string[] = [];
    const service = new EngineService(() => fakeEngine(log, { hang: true }));
    const controller = new AbortController();
    const search = service.analyse(START, { nodes: 1, signal: controller.signal });
    await vi.waitFor(() => expect(log).toContain('go nodes 1'));
    controller.abort();
    await expect(search).rejects.toSatisfy(isAbort);
    // The engine is told too: otherwise it works to the end, and the next request waits.
    expect(log.at(-1)).toBe('stop');
  });

  it('does not start a search that was aborted while the engine got ready', async () => {
    const log: string[] = [];
    const service = new EngineService(() => fakeEngine(log));
    const controller = new AbortController();
    const search = service.analyse(START, { nodes: 1, signal: controller.signal });
    controller.abort();
    await expect(search).rejects.toSatisfy(isAbort);
    await service.analyse(AFTER_E4, { nodes: 2 });
    expect(log.filter((l) => l.startsWith('go'))).toEqual(['go nodes 2']);
    expect(log).not.toContain('(terminated)');
  });
});

describe('workerTransport', () => {
  it('reports a worker that could not load or run, and a message it could not read', () => {
    const worker = { postMessage: vi.fn(), terminate: vi.fn() } as unknown as Worker;
    const errors: string[] = [];
    workerTransport(worker).onError!((e) => errors.push(e.message));
    worker.onerror!(new ErrorEvent('error', { message: 'out of memory' }));
    worker.onmessageerror!(new MessageEvent('messageerror'));
    expect(errors).toEqual(['out of memory', 'engine sent an unreadable message']);
  });
});
