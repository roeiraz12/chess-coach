/**
 * Training items (spec 4.4, A4.2): a mistake the user practised, kept with its results so the
 * daily review (A4.3) can schedule it. One item per position and wrong move: the same mistake
 * again, in this game or another, adds a result to the same item, never a second item.
 */
import type { Game, ReviewResult, TrainingItem } from '../../model/types';
import { db as defaultDb, type ChessCoachDb } from '../../db/db';
import type { TreeNode } from '../pgn/tree';
import { positionKey } from '../analysis/analyseGame';
import { uuidV5 } from '../pgn/hash';
import { newSrs, schedule } from './srs';

/** How an exercise ended: found alone, found after hints, or the solution shown. */
export type ExerciseResult = 'solved' | 'hinted' | 'revealed';

export const REVIEW_RESULT: Record<ExerciseResult, ReviewResult> = {
  solved: 'correct',
  hinted: 'hint',
  revealed: 'wrong',
};

/** The item's id: the same for the same position and wrong move, whatever the game. */
export const trainingItemId = (fen: string, playedUci: string) =>
  uuidV5(`mistake ${positionKey(fen)} ${playedUci}`);

export interface TrainingResultInput {
  game: Pick<Game, 'id'>;
  /** The ply of the user's mistake on the main line. */
  mistakePly: number;
  line: TreeNode[];
  result: ExerciseResult;
  hints: number;
  tries: number;
  /** The engine's best move there, and other moves that keep the eval. */
  solutionUci?: string[];
  tags?: TrainingItem['tags'];
}

/** Adds the result to the item for this mistake, making the item the first time. */
export async function saveTraining(
  input: TrainingResultInput,
  database: ChessCoachDb = defaultDb,
  now: Date = new Date(),
): Promise<TrainingItem> {
  const before = input.line[input.mistakePly - 1]!;
  const played = input.line[input.mistakePly]!;
  const id = await trainingItemId(before.fen, played.uci);
  const at = now.toISOString();
  const entry = { at, result: REVIEW_RESULT[input.result], hintsUsed: input.hints };
  return database.transaction('rw', database.trainingItems, async () => {
    const item = await database.trainingItems.get(id);
    const base: TrainingItem = item
      ? { ...item, history: [...item.history, entry], updatedAt: at }
      : {
          id,
          sourceType: 'game-mistake',
          sourceGameId: input.game.id,
          sourcePly: input.mistakePly,
          fen: before.fen,
          positionKey: positionKey(before.fen),
          playedUci: played.uci,
          solutionUci: input.solutionUci ?? [],
          acceptableUci: [],
          tags: input.tags ?? [],
          srs: newSrs(now),
          history: [entry],
          ownerId: null,
          createdAt: at,
          updatedAt: at,
          deletedAt: null,
        };
    const next = { ...base, srs: schedule(base.srs, entry.result, now) };
    await database.trainingItems.put(next);
    return next;
  });
}
