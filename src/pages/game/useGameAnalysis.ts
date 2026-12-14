import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { AnalysisProfile, Game, PositionEval } from '../../model/types';
import { db } from '../../db/db';
import { LEVEL_ORDER } from '../../services/engine/config';
import { analyseGame, type Progress } from '../../services/analysis/analyseGame';
import { engineService, isAbort } from '../../services/engine/engineService';

export type RunState =
  | { kind: 'running'; progress: Progress | null }
  | { kind: 'stopped' }
  | { kind: 'done' }
  | { kind: 'failed' }
  | { kind: 'unsupported' }; // Chess960 and other variants: no engine in A2

export interface GameAnalysisState {
  /**
   * The engine result for a main-line ply: from the chosen level, or, until it gets there, from
   * another level that already has it (spec 4.1: Fast results show until the chosen level is done).
   */
  positionAt: (ply: number) => PositionEval | undefined;
  run: RunState;
  stop: () => void;
  resume: () => void;
}

/**
 * Analyses the open game at `level` with the shared engine, in the foreground.
 * Stops when the screen closes or the level changes; the next time it continues from the saved
 * position. The board reads the saved record live, so it updates after every position.
 */
export function useGameAnalysis(game: Game, level: AnalysisProfile): GameAnalysisState {
  const unsupported = game.variant !== 'standard';
  const [run, setRun] = useState<RunState>({ kind: 'running', progress: null });
  const [attempt, setAttempt] = useState(0);
  // Reset the run state when the level changes (React's "adjust state on prop change" pattern).
  const [runKey, setRunKey] = useState(`${level}:${attempt}`);
  if (runKey !== `${level}:${attempt}`) {
    setRunKey(`${level}:${attempt}`);
    setRun({ kind: 'running', progress: null });
  }

  const analyses = useLiveQuery(
    () => db.analyses.where('gameId').equals(game.id).toArray(),
    [game.id],
  );
  // The chosen level first, then the others: complete before partial, deeper before simpler.
  const rank = (a: { profile: AnalysisProfile; status: string }) =>
    a.profile === level ? -1 : (a.status === 'complete' ? 0 : 10) - LEVEL_ORDER.indexOf(a.profile);
  const ordered = [...(analyses ?? [])].sort((a, b) => rank(a) - rank(b));

  const stopped = run.kind === 'stopped';
  useEffect(() => {
    if (unsupported || stopped) return;
    const controller = new AbortController();
    analyseGame({
      game,
      profile: level,
      engine: engineService(),
      priority: 'foreground',
      signal: controller.signal,
      onProgress: (progress) => setRun({ kind: 'running', progress }),
    }).then(
      () => setRun({ kind: 'done' }),
      (e: unknown) => {
        if (!isAbort(e)) setRun({ kind: 'failed' });
      },
    );
    return () => controller.abort();
    // game.id, not game: the record object changes on every library update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.id, level, unsupported, stopped, attempt]);

  return {
    positionAt: (ply) => ordered.find((a) => a.positions[ply])?.positions[ply],
    run: unsupported ? { kind: 'unsupported' } : run,
    stop: () => setRun({ kind: 'stopped' }),
    resume: () => setAttempt((a) => a + 1),
  };
}
