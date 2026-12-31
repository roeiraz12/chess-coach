/**
 * The transfer file (A2.3): the library and its analyses in one JSON file, to analyse on a
 * computer and look on the phone (lesson 20). Loading merges: nothing is overwritten that is
 * as good or better, and the same game is never added twice (same id = same PGN, ADR-0005).
 * A game already here only gets what analysing and opening it would have added: accuracy, the
 * opening's name and when it was opened.
 *
 * Training items (A4.2) travel too: one per position and wrong move, merged by their results,
 * and only with their game: an exercise cannot be shown without it.
 *
 * Not in the file: the analysis queue (each device has its own), the settings and the
 * import history. Deleted games stay out.
 */
import { db as defaultDb, type ChessCoachDb } from '../../db/db';
import { requestPersistentStorage } from '../../db/persist';
import type { AnalysisJob, Game, GameAnalysis, TrainingItem } from '../../model/types';
import { jobId } from '../analysis/queue';
import { localDay } from '../library/months';

export const TRANSFER_FORMAT = 'chess-coach-transfer';
export const TRANSFER_VERSION = 1;

export interface TransferFile {
  format: typeof TRANSFER_FORMAT;
  version: number;
  exportedAt: string;
  games: Game[];
  analyses: GameAnalysis[];
  /** From A4.2; older files have none. */
  trainingItems?: TrainingItem[];
}

export interface LoadResult {
  gamesAdded: number;
  gamesKnown: number;
  analysesAdded: number;
  analysesImproved: number;
  trainingItemsAdded: number;
}

export class TransferError extends Error {
  constructor(readonly kind: 'not-transfer' | 'newer-version') {
    super(kind);
    this.name = 'TransferError';
  }
}

export async function exportTransfer(
  database: ChessCoachDb = defaultDb,
  now = new Date(),
): Promise<TransferFile> {
  const games = (await database.games.toArray()).filter((g) => g.deletedAt === null);
  const ids = new Set(games.map((g) => g.id));
  const analyses = (await database.analyses.toArray()).filter((a) => ids.has(a.gameId));
  const trainingItems = (await database.trainingItems.toArray()).filter(
    (t) => !t.deletedAt && t.sourceGameId !== undefined && ids.has(t.sourceGameId),
  );
  return {
    format: TRANSFER_FORMAT,
    version: TRANSFER_VERSION,
    exportedAt: now.toISOString(),
    games,
    analyses,
    trainingItems,
  };
}

/** "chess-coach-2026-12-15.json" */
export const transferFileName = (now = new Date()) => `chess-coach-${localDay(now)}.json`;

/** Better = complete over partial, then further along. Equal is not better: keep what is here. */
function better(incoming: GameAnalysis, local: GameAnalysis): boolean {
  if (incoming.status === 'complete' && local.status !== 'complete') return true;
  if (incoming.status !== 'complete' && local.status === 'complete') return false;
  return incoming.positions.length > local.positions.length;
}

function parseFile(text: string): TransferFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new TransferError('not-transfer');
  }
  const file = data as Partial<TransferFile> | null;
  if (file?.format !== TRANSFER_FORMAT || !Array.isArray(file.games)) {
    throw new TransferError('not-transfer');
  }
  if (typeof file.version !== 'number' || file.version > TRANSFER_VERSION) {
    throw new TransferError('newer-version');
  }
  return { ...file, analyses: Array.isArray(file.analyses) ? file.analyses : [] } as TransferFile;
}

const isText = (...values: unknown[]) => values.every((v) => typeof v === 'string');

/** A damaged file must not put in the library what the screens cannot draw. */
const isGame = (g: Game | null) =>
  !!g &&
  isText(g.id, g.pgnHash, g.pgnOriginal, g.white, g.black, g.result, g.speed) &&
  isText(g.createdAt, g.updatedAt) &&
  !!g.id &&
  !!g.pgnHash &&
  !!g.pgnOriginal &&
  (g.date === null || !Number.isNaN(Date.parse(g.date))) &&
  Array.isArray(g.tags) &&
  Object.values(g.accuracy ?? {}).every((v) => typeof v === 'number');

const isAnalysis = (a: GameAnalysis | null) =>
  !!a &&
  isText(a.id, a.gameId, a.updatedAt) &&
  Array.isArray(a.positions) &&
  Array.isArray(a.moves);

const isItem = (t: TrainingItem | null) =>
  !!t && isText(t.id, t.updatedAt, t.srs?.due) && Array.isArray(t.history);

export async function loadTransfer(
  text: string,
  database: ChessCoachDb = defaultDb,
): Promise<LoadResult> {
  const file = parseFile(text);
  const result: LoadResult = {
    gamesAdded: 0,
    gamesKnown: 0,
    analysesAdded: 0,
    analysesImproved: 0,
    trainingItemsAdded: 0,
  };

  const tables = [database.games, database.analyses, database.jobs, database.trainingItems];
  await database.transaction('rw', tables, async () => {
    // Games: a game already here (by id or PGN hash, even if deleted here) is not added.
    const valid = file.games.filter((g) => isGame(g) && !g.deletedAt);
    const known = new Set(
      await database.games
        .bulkGet(valid.map((g) => g.id))
        .then((l) => l.filter(Boolean).map((g) => g!.id)),
    );
    const hashes = new Set(
      (
        await database.games
          .where('pgnHash')
          .anyOf(valid.map((g) => g.pgnHash))
          .toArray()
      ).map((g) => g.pgnHash),
    );
    const fresh: Game[] = [];
    for (const g of valid) {
      if (known.has(g.id) || hashes.has(g.pgnHash)) {
        result.gamesKnown++;
        continue;
      }
      hashes.add(g.pgnHash); // the same game twice in the file
      // It came from another device's import: that import's record is not here.
      fresh.push({ ...g, importBatchId: undefined });
    }
    await database.games.bulkAdd(fresh);
    result.gamesAdded = fresh.length;

    // Analyses: only of games that are here now, and only when better than the one here.
    const here = new Map(
      (await database.games.bulkGet(valid.map((g) => g.id))).flatMap((g) =>
        g && !g.deletedAt ? [[g.id, g] as const] : [],
      ),
    );
    const fromFile = new Map(valid.map((g) => [g.id, g]));
    const incoming = file.analyses.filter((a) => isAnalysis(a) && here.has(a.gameId));
    const local = await database.analyses.bulkGet(incoming.map((a) => a.id));
    const put: GameAnalysis[] = [];
    incoming.forEach((a, i) => {
      const mine = local[i];
      if (!mine) result.analysesAdded++;
      else if (better(a, mine)) result.analysesImproved++;
      else return;
      // Key moments are the user's: another color here means deriving them again (regradeOld).
      const sameColor = fromFile.get(a.gameId)!.userColor === here.get(a.gameId)!.userColor;
      put.push(sameColor ? a : { ...a, algorithmVersion: 0 });
    });
    await database.analyses.bulkPut(put);
    const completed = put.filter((a) => a.status === 'complete');

    // What the analysis and the visits left on the game: a known game gets what it is missing.
    // The accuracy is that of the analysis finished last (Game.accuracy), so it changes when that
    // one came from the file.
    const taken = new Set(completed.map((a) => a.id));
    for (const gameId of new Set(completed.map((a) => a.gameId))) {
      const all = await database.analyses.where('gameId').equals(gameId).toArray();
      const last = all
        .filter((a) => a.status === 'complete')
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
      if (last?.accuracyWhite === undefined || !taken.has(last.id)) continue;
      const accuracy = { white: last.accuracyWhite, black: last.accuracyBlack };
      await database.games.update(gameId, { accuracy });
      here.get(gameId)!.accuracy = accuracy;
    }
    for (const [id, game] of here) {
      const other = fromFile.get(id)!;
      const missing: Partial<Game> = {};
      if (!game.accuracy && other.accuracy) missing.accuracy = other.accuracy;
      if (!game.openedAt && other.openedAt) missing.openedAt = other.openedAt;
      // The three belong together: all from the file, or none.
      if (!game.openingName && game.bookExitPly === undefined) {
        if (other.eco) missing.eco = other.eco;
        if (other.openingName) missing.openingName = other.openingName;
        if (other.bookExitPly !== undefined) missing.bookExitPly = other.bookExitPly;
      }
      if (Object.keys(missing).length > 0) await database.games.update(id, missing);
    }

    // A game that now has a complete analysis needs no more work here. The job of that level is
    // done (the progress bar counts it); a job still waiting at another level is dropped, as the
    // queue itself does: calling it done would promise an analysis that does not exist.
    const jobs = await database.jobs
      .where('gameId')
      .anyOf([...new Set(completed.map((a) => a.gameId))])
      .toArray();
    const waiting = jobs.filter((j) => j.status === 'queued' || j.status === 'failed');
    await database.jobs.bulkDelete(waiting.map((j) => j.id));
    const running = new Set(jobs.filter((j) => j.status === 'running').map((j) => j.id));
    const done = completed
      .map((a): AnalysisJob => ({
        id: jobId(a.gameId, a.profile),
        gameId: a.gameId,
        profile: a.profile,
        status: 'done',
        priority: 0,
        kind: 'full',
        queuedAt: new Date().toISOString(),
        attempts: 0,
      }))
      .filter((j) => !running.has(j.id));
    await database.jobs.bulkPut(done);

    // Training items: new ones are added; the same item gets the results it is missing, and the
    // schedule of whichever side practised it last. Older files also hold items whose game is
    // not in the file: without the game here they cannot be shown, so they stay out.
    const wanted = (Array.isArray(file.trainingItems) ? file.trainingItems : []).filter(isItem);
    const games = await database.games.bulkGet(wanted.map((t) => t.sourceGameId ?? ''));
    const items = wanted.filter((_, i) => games[i] && !games[i].deletedAt);
    const mine = await database.trainingItems.bulkGet(items.map((t) => t.id));
    const merged: TrainingItem[] = [];
    items.forEach((t, i) => {
      const old = mine[i];
      if (!old) {
        result.trainingItemsAdded++;
        merged.push(t);
        return;
      }
      const seen = new Set(old.history.map((h) => h.at));
      const history = [...old.history, ...t.history.filter((h) => !seen.has(h.at))].sort((a, b) =>
        a.at.localeCompare(b.at),
      );
      if (history.length === old.history.length) return;
      const newer = t.updatedAt > old.updatedAt ? t : old;
      merged.push({ ...newer, history });
    });
    await database.trainingItems.bulkPut(merged);
  });
  if (result.gamesAdded > 0 || result.analysesAdded > 0) void requestPersistentStorage();
  return result;
}
