import { renderHook, waitFor } from '@testing-library/react';
import type { AnalyseOptions } from '../../services/engine/engineService';
import { useLiveEval } from './useLiveEval';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
// Fool's mate: White is mated, nothing to ask the engine.
const MATED = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';

function fakeEngine() {
  const calls: { fen: string; options: AnalyseOptions }[] = [];
  return {
    calls,
    analyse: (fen: string, options: AnalyseOptions) => {
      calls.push({ fen, options });
      return new Promise<never>((resolve, reject) => {
        options.signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
        setTimeout(
          () =>
            (resolve as (r: unknown) => void)({
              bestmove: 'e2e4',
              lines: [{ uciMoves: ['e2e4', 'e7e5'], eval: { kind: 'cp', value: 40 } }],
              depth: 12,
            }),
          10,
        );
      });
    },
  };
}

describe('live analysis off the main line', () => {
  it('analyses the position at once, ahead of the queue, and keeps the result', async () => {
    const engine = fakeEngine();
    const { result, rerender } = renderHook(
      ({ fen }: { fen: string | undefined }) => useLiveEval(fen, 200_000, engine),
      { initialProps: { fen: START as string | undefined } },
    );
    expect(result.current(START)).toBeUndefined();
    await waitFor(() => expect(result.current(START)?.bestUci).toBe('e2e4'));
    expect(result.current(START)).toMatchObject({ eval: { kind: 'cp', value: 40 } });
    expect(engine.calls[0]!.options).toMatchObject({ nodes: 200_000, priority: 'foreground' });

    // Back on a position already analysed: no new search.
    rerender({ fen: undefined });
    rerender({ fen: START });
    expect(engine.calls).toHaveLength(1);
  });

  it('drops a search when the user moves on, and needs no engine for a mate', async () => {
    const engine = fakeEngine();
    const { result, rerender } = renderHook(
      ({ fen }: { fen: string }) => useLiveEval(fen, 100_000, engine),
      { initialProps: { fen: AFTER_E4 } },
    );
    rerender({ fen: MATED });
    expect(engine.calls.map((c) => c.fen)).toEqual([AFTER_E4]);
    expect(engine.calls[0]!.options.signal?.aborted).toBe(true);
    expect(result.current(MATED)).toMatchObject({ eval: { kind: 'mate', value: 0 }, winPct: 0 });
  });
});
