/**
 * The daily review (spec 4.4, A4.3, lessons 24–25): today's exercises as one session.
 * - Due items first (FSRS, ADR-0015), the oldest due first.
 * - Then new ones: the user's own mistakes (mistake or blunder) in games the user opened,
 *   the most recently opened first. The engine's own move graded a mistake is left out.
 * - At most `limit` a day (settings: 5, 10 or 20); what was practised today counts.
 * The session lives on this device (localStorage), so "continue · exercise N" survives a reload.
 */
import type {
  Game,
  GameAnalysis,
  ReviewResult,
  TrainingItem,
  TrainingSession,
} from '../../model/types';
import { db as defaultDb, type ChessCoachDb } from '../../db/db';
import { isMistakeOrWorse } from '../analysis/grade';
import { positionKey } from '../analysis/analyseGame';
import { LEVEL_ORDER } from '../engine/config';
import { turnOf } from '../game/position';
import { parseGames } from '../pgn/parse';
import { mainline } from '../pgn/tree';
import { newSrs, schedule, tomorrow } from './srs';
import { trainingItemId } from './store';

export const DAILY_LIMITS = [5, 10, 20] as const;
export type DailyLimit = (typeof DAILY_LIMITS)[number];
export const DEFAULT_DAILY_LIMIT: DailyLimit = 5;

const startOfDay = (now: Date) => {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d;
};
const isToday = (iso: string, now: Date) =>
  new Date(iso) >= startOfDay(now) && new Date(iso) < tomorrow(now);

/** Items with a result today (in a session or from the game screen). */
export const practisedToday = (items: TrainingItem[], now: Date) =>
  items.filter((i) => i.history.some((h) => isToday(h.at, now)));

/** A mistake of the user's that is not an item yet. */
interface NewMistake {
  game: Game;
  ply: number;
  fen: string;
  playedUci: string;
  solutionUci: string[];
  tags: TrainingItem['tags'];
}

/** The best finished analysis of a game: deeper first. */
function bestAnalysis(analyses: GameAnalysis[]): GameAnalysis | undefined {
  return analyses
    .filter((a) => a.status === 'complete')
    .sort((a, b) => LEVEL_ORDER.indexOf(b.profile) - LEVEL_ORDER.indexOf(a.profile))[0];
}

/** The first `count` new mistakes. Stops there: every game read is a big analysis record. */
async function newMistakes(
  database: ChessCoachDb,
  known: Set<string>,
  count: number,
): Promise<NewMistake[]> {
  const games = (await database.games.toArray())
    .filter((g) => g.deletedAt === null && g.openedAt && g.userColor)
    .sort((a, b) => b.openedAt!.localeCompare(a.openedAt!));
  const out: NewMistake[] = [];
  for (const game of games) {
    const analysis = bestAnalysis(
      await database.analyses.where('gameId').equals(game.id).toArray(),
    );
    if (!analysis) continue;
    const [parsed] = parseGames(game.pgnOriginal);
    if (!parsed?.ok) continue;
    const line = mainline(parsed.tree);
    for (const move of analysis.moves) {
      const before = line[move.ply - 1];
      if (!before || !line[move.ply] || !isMistakeOrWorse(move.classification)) continue;
      if (turnOf(before.fen) !== game.userColor || move.playedUci === move.bestUci) continue;
      const id = await trainingItemId(before.fen, move.playedUci);
      if (known.has(id)) continue;
      known.add(id);
      out.push({
        game,
        ply: move.ply,
        fen: before.fen,
        playedUci: move.playedUci,
        solutionUci: move.bestUci ? [move.bestUci] : [],
        tags: move.tags ?? [],
      });
      if (out.length >= count) return out;
    }
  }
  return out;
}

/**
 * How many are left for today, and which (due ones, then new mistakes); `done` = practised
 * today. Nothing is written.
 */
export async function todaysQueue(
  limit: number,
  database: ChessCoachDb = defaultDb,
  now: Date = new Date(),
): Promise<{
  due: TrainingItem[];
  fresh: NewMistake[];
  left: number;
  done: number;
  /** All items that can be practised here: some exist, just none due today. */
  items: number;
}> {
  const all = (await database.trainingItems.toArray()).filter((i) => i.deletedAt === null);
  // An item whose game is not on this device cannot be shown, so it takes no place today.
  const gameIds = [...new Set(all.flatMap((i) => i.sourceGameId ?? []))];
  const here = new Set(await database.games.where('id').anyOf(gameIds).primaryKeys());
  const items = all.filter((i) => i.sourceGameId !== undefined && here.has(i.sourceGameId));
  const done = practisedToday(items, now).length;
  const left = Math.max(0, limit - done);
  const end = tomorrow(now).toISOString();
  const due = items
    .filter((i) => i.srs.due < end && !i.history.some((h) => isToday(h.at, now)))
    .sort((a, b) => a.srs.due.localeCompare(b.srs.due))
    .slice(0, left);
  const fresh =
    due.length < left
      ? await newMistakes(database, new Set(all.map((i) => i.id)), left - due.length)
      : [];
  return { due, fresh, left, done, items: items.length };
}

// ---------- the session ----------

const KEY = 'chess-coach:daily-session';

export function loadSession(now: Date = new Date()): TrainingSession | null {
  try {
    const raw = localStorage.getItem(KEY);
    const s = raw ? (JSON.parse(raw) as TrainingSession) : null;
    // Yesterday's unfinished session is dropped: today has its own queue.
    return s && isToday(s.startedAt, now) ? s : null;
  } catch {
    return null;
  }
}

export function saveSession(s: TrainingSession | null): void {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode: the session lasts until the page closes.
  }
}

/**
 * Today's session: the open one, or a new one from today's queue (new mistakes become items),
 * or today's finished one when nothing is left.
 */
export async function startSession(
  limit: number,
  database: ChessCoachDb = defaultDb,
  now: Date = new Date(),
): Promise<TrainingSession | null> {
  const open = loadSession(now);
  if (open && !open.finishedAt) return open;
  const { due, fresh } = await todaysQueue(limit, database, now);
  // Nothing new: today's finished session (its summary), or nothing at all.
  if (due.length + fresh.length === 0) return open;
  const at = now.toISOString();
  const created: TrainingItem[] = [];
  for (const m of fresh)
    created.push({
      id: await trainingItemId(m.fen, m.playedUci),
      sourceType: 'game-mistake',
      sourceGameId: m.game.id,
      sourcePly: m.ply,
      fen: m.fen,
      positionKey: positionKey(m.fen),
      playedUci: m.playedUci,
      solutionUci: m.solutionUci,
      acceptableUci: [],
      tags: m.tags,
      srs: newSrs(now),
      history: [],
      ownerId: null,
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
    });
  await database.trainingItems.bulkPut(created);
  const session: TrainingSession = {
    id: `daily-${at}`,
    kind: 'daily',
    itemIds: [...due.map((i) => i.id), ...created.map((i) => i.id)],
    currentIndex: 0,
    results: {},
    startedAt: at,
  };
  saveSession(session);
  return session;
}

/** A result in the session; the last one finishes it. */
export function withResult(s: TrainingSession, itemId: string, result: ReviewResult) {
  return { ...s, results: { ...s.results, [itemId]: result } };
}

export function advance(s: TrainingSession, now: Date = new Date()): TrainingSession {
  const currentIndex = s.currentIndex + 1;
  return currentIndex >= s.itemIds.length
    ? { ...s, currentIndex: s.itemIds.length, finishedAt: now.toISOString() }
    : { ...s, currentIndex };
}

/** "Skip": no grade, back tomorrow (lesson 24). */
export async function skipItem(
  itemId: string,
  database: ChessCoachDb = defaultDb,
  now: Date = new Date(),
): Promise<void> {
  const at = now.toISOString();
  await database.trainingItems
    .where('id')
    .equals(itemId)
    .modify((item) => {
      item.history.push({ at, result: 'skipped', hintsUsed: 0 });
      item.srs = schedule(item.srs, 'skipped', now);
      item.updatedAt = at;
    });
}
