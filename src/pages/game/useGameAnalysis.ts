import { useEffect, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type {
  AnalysisProfile,
  Game,
  GameAnalysis,
  MoveAnalysis,
  PositionEval,
} from '../../model/types';
import { db } from '../../db/db';
import { LEVEL_ORDER } from '../../services/engine/config';
import type { Progress } from '../../services/analysis/analyseGame';
import { enqueueOpened, jobId, queueRunner, queueStore } from '../../services/analysis/queue';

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
  /** The graded move that led to a main-line ply (A3), from the same analyses, in the same order. */
  moveAt: (ply: number) => MoveAnalysis | undefined;
  run: RunState;
  /** The finished analysis at the chosen level, for the summary (A3). */
  complete: GameAnalysis | undefined;
  stop: () => void;
  resume: () => void;
}

/**
 * The open game goes to the top of the analysis queue (spec 8.6): the chosen level, then Fast.
 * The queue runner does the work; this hook only asks and watches. The saved record is read
 * live, so the board updates after every position.
 */
export function useGameAnalysis(game: Game, level: AnalysisProfile): GameAnalysisState {
  const unsupported = game.variant !== 'standard';
  const queue = useSyncExternalStore(queueStore.subscribe, queueStore.get);

  useEffect(() => {
    if (unsupported) return;
    void enqueueOpened(game, level).then((priority) => queueRunner().poke(priority));
    // game.id, not game: the record object changes on every library update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.id, level, unsupported]);

  const analyses = useLiveQuery(
    () => db.analyses.where('gameId').equals(game.id).toArray(),
    [game.id],
  );
  const job = useLiveQuery(() => db.jobs.get(jobId(game.id, level)), [game.id, level]);

  // The chosen level first, then the others: complete before partial, deeper before simpler.
  // The chosen level's rank is below any other (others go from 10 down to -2), so it is always
  // first: a finished deeper level must not hide that the chosen one is done too.
  const rank = (a: { profile: AnalysisProfile; status: string }) =>
    a.profile === level
      ? -100
      : (a.status === 'complete' ? 0 : 10) - LEVEL_ORDER.indexOf(a.profile);
  const ordered = [...(analyses ?? [])].sort((a, b) => rank(a) - rank(b));
  const complete = ordered[0]?.profile === level && ordered[0].status === 'complete';

  let run: RunState;
  if (unsupported) run = { kind: 'unsupported' };
  else if (complete) run = { kind: 'done' };
  else if (queue.paused) run = { kind: 'stopped' };
  else if (job?.status === 'failed') run = { kind: 'failed' };
  else if (queue.current?.gameId === game.id && queue.current.profile === level)
    run = { kind: 'running', progress: queue.current.progress };
  else run = { kind: 'running', progress: null };

  return {
    positionAt: (ply) => ordered.find((a) => a.positions[ply])?.positions[ply],
    // moves[i] is the move into ply i + 1 (buildMoves starts at ply 1).
    moveAt: (ply) => ordered.find((a) => a.moves[ply - 1]?.ply === ply)?.moves[ply - 1],
    run,
    complete: complete ? ordered[0] : undefined,
    stop: () => queueRunner().pause(),
    resume: () => {
      queueRunner().resume();
      if (job?.status === 'failed') {
        void enqueueOpened(game, level).then((priority) => queueRunner().poke(priority));
      }
    },
  };
}
