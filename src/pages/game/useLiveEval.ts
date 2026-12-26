import { useEffect, useState } from 'react';
import type { PositionEval } from '../../model/types';
import { terminalEval } from '../../services/analysis/analyseGame';
import { winPct } from '../../services/engine/uci';
import {
  engineService,
  isAbort,
  type EngineService,
  type Priority,
} from '../../services/engine/engineService';

const key = (fen: string, nodes: number) => `${nodes} ${fen}`;

/**
 * The engine on positions off the main line (owner's request, A3.2): as the user moves in a
 * variation, the position on the board is analysed at once, ahead of the background queue.
 * Results are kept by position for the time the game is open, so going back is instant.
 * Returns a lookup: the eval of a position if it is known yet. A mate or stalemate needs no engine.
 */
export function useLiveEval(
  fen: string | undefined,
  nodes: number,
  engine?: Pick<EngineService, 'analyse'>,
  /** 'background' for the bot's eval bar: the bot's own move goes first. */
  priority: Priority = 'foreground',
): (fen: string) => PositionEval | undefined {
  const [cache, setCache] = useState<Record<string, PositionEval>>({});

  useEffect(() => {
    if (!fen || cache[key(fen, nodes)] || terminalEval(fen)) return;
    const service = engine ?? (typeof Worker === 'undefined' ? undefined : engineService());
    if (!service) return;
    const abort = new AbortController();
    service.analyse(fen, { nodes, priority, signal: abort.signal }).then(
      (r) => {
        const top = r.lines[0];
        if (!top) return;
        const result: PositionEval = {
          ply: 0,
          bestUci: r.bestmove,
          lineUci: top.uciMoves,
          eval: top.eval,
          winPct: winPct(top.eval),
          depth: r.depth,
        };
        setCache((c) => ({ ...c, [key(fen, nodes)]: result }));
      },
      (error: unknown) => {
        if (!isAbort(error)) console.warn('live analysis failed', error);
      },
    );
    return () => abort.abort(); // the user moved on: this position is not needed now
  }, [fen, nodes, engine, cache, priority]);

  return (f: string) => terminalEval(f) ?? cache[key(f, nodes)];
}
