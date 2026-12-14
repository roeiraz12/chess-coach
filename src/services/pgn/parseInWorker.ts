import { parseGames, type ParsedGame } from './parse';

export type PgnWorkerReply =
  | { type: 'progress'; fraction: number; games: number }
  | { type: 'done'; games: ParsedGame[] }
  | { type: 'error'; message: string };

/**
 * parseGames in a Web Worker (src/workers/pgnWorker.ts). Where there is no Worker (tests),
 * it runs here instead, with the same result.
 */
export function parseInWorker(
  text: string,
  onProgress?: (fraction: number, games: number) => void,
): Promise<ParsedGame[]> {
  if (typeof Worker === 'undefined') return Promise.resolve(parseGames(text, onProgress));
  // Vite bundles the worker file because of this exact `new Worker(new URL(...))` form.
  const worker = new Worker(new URL('../../workers/pgnWorker.ts', import.meta.url), {
    type: 'module',
  });
  return new Promise<ParsedGame[]>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<PgnWorkerReply>) => {
      const m = event.data;
      if (m.type === 'progress') onProgress?.(m.fraction, m.games);
      else if (m.type === 'done') resolve(m.games);
      else reject(new Error(m.message));
    };
    worker.onerror = (event) => reject(new Error(event.message || 'pgn worker failed'));
    worker.postMessage({ text });
  }).finally(() => worker.terminate());
}
