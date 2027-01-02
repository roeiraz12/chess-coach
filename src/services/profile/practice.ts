/**
 * "Practice this" (spec 11.6, lesson 29): a session of the newest PROFILE.practiceSize moments
 * of one profile item, in the exercise screen. A moment that has no review item yet gets one
 * (spec 4.4), so what is practised here also comes back in the daily review.
 * The session is kept apart from the daily one, on this device (localStorage).
 */
import { db as defaultDb, type ChessCoachDb } from '../../db/db';
import type { TrainingItem, TrainingSession } from '../../model/types';
import { positionKey } from '../analysis/analyseGame';
import { PROFILE, LEVEL_ORDER } from '../engine/config';
import { parseGames } from '../pgn/parse';
import { mainline } from '../pgn/tree';
import { newSrs } from '../training/srs';
import { trainingItemId } from '../training/store';
import type { Moment } from './profile';

const KEY = 'chess-coach:practice-session';

export function loadPractice(): TrainingSession | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as TrainingSession) : null;
  } catch {
    return null;
  }
}

export function savePractice(s: TrainingSession | null): void {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode: the session lasts until the page closes.
  }
}

/**
 * A new practice session from these moments (the newest first), or null when none of them can
 * be an exercise (the game is gone, or the move played was the engine's own).
 */
export async function startPractice(
  moments: Moment[],
  database: ChessCoachDb = defaultDb,
  now: Date = new Date(),
): Promise<TrainingSession | null> {
  const at = now.toISOString();
  const itemIds: string[] = [];
  const created: TrainingItem[] = [];
  for (const m of [...moments].sort((a, b) => b.when.localeCompare(a.when))) {
    if (itemIds.length >= PROFILE.practiceSize) break;
    const game = await database.games.get(m.gameId);
    const [parsed] = game && game.deletedAt === null ? parseGames(game.pgnOriginal) : [];
    if (!parsed?.ok) continue;
    const before = mainline(parsed.tree)[m.ply - 1];
    // The deepest complete analysis gives the solution, like the daily review.
    const analysis = (await database.analyses.where('gameId').equals(m.gameId).toArray())
      .filter((a) => a.status === 'complete')
      .sort((a, b) => LEVEL_ORDER.indexOf(b.profile) - LEVEL_ORDER.indexOf(a.profile))[0];
    const move = analysis?.moves.find((x) => x.ply === m.ply);
    if (!before || !move?.bestUci || move.playedUci === move.bestUci) continue;
    const id = await trainingItemId(before.fen, move.playedUci);
    if (itemIds.includes(id)) continue;
    itemIds.push(id);
    if (await database.trainingItems.get(id)) continue; // keeps its history and schedule
    created.push({
      id,
      sourceType: 'game-mistake',
      sourceGameId: m.gameId,
      sourcePly: m.ply,
      fen: before.fen,
      positionKey: positionKey(before.fen),
      playedUci: move.playedUci,
      solutionUci: [move.bestUci],
      acceptableUci: [],
      tags: move.tags ?? [],
      srs: newSrs(now),
      history: [],
      ownerId: null,
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
    });
  }
  if (itemIds.length === 0) return null;
  await database.trainingItems.bulkPut(created);
  const session: TrainingSession = {
    id: `practice-${at}`,
    kind: 'practice-theme',
    itemIds,
    currentIndex: 0,
    results: {},
    startedAt: at,
  };
  savePractice(session);
  return session;
}
