/**
 * The transfer file (A2.3): the library and its analyses in one JSON file, to analyse on a
 * computer and look on the phone (lesson 20). Loading merges: nothing is overwritten that is
 * as good or better, and the same game is never added twice (same id = same PGN, ADR-0005).
 *
 * Training items (A4.2) travel too: one per position and wrong move, merged by their results.
 *
 * Not in the file: the analysis queue (each device has its own), the settings and the
 * import history. Deleted games stay out.
 */
import { db as defaultDb, type ChessCoachDb } from '../../db/db';
import type { Game, GameAnalysis, TrainingItem } from '../../model/types';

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
  const trainingItems = (await database.trainingItems.toArray()).filter((t) => !t.deletedAt);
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
export const transferFileName = (now = new Date()) =>
  `chess-coach-${now.toISOString().slice(0, 10)}.json`;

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
    // Games: a game already here (by id or PGN hash, even if deleted here) is left as it is.
    const valid = file.games.filter((g) => g?.id && g.pgnOriginal && g.pgnHash && !g.deletedAt);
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
    const here = new Set(
      (await database.games.bulkGet([...new Set(file.analyses.map((a) => a?.gameId))]))
        .filter((g) => g && !g.deletedAt)
        .map((g) => g!.id),
    );
    const incoming = file.analyses.filter(
      (a) => a?.id && here.has(a.gameId) && Array.isArray(a.positions),
    );
    const local = await database.analyses.bulkGet(incoming.map((a) => a.id));
    const put: GameAnalysis[] = [];
    incoming.forEach((a, i) => {
      const mine = local[i];
      if (!mine) result.analysesAdded++;
      else if (better(a, mine)) result.analysesImproved++;
      else return;
      put.push(a);
    });
    await database.analyses.bulkPut(put);

    // A game that now has a complete analysis needs no background job: mark its waiting jobs
    // done, so the progress bar counts it. (Games without a job get a done job from ensureJobs.)
    const completed = new Set(put.filter((a) => a.status === 'complete').map((a) => a.gameId));
    const jobs = await database.jobs
      .where('gameId')
      .anyOf([...completed])
      .toArray();
    const waiting = jobs.filter((j) => j.status === 'queued' || j.status === 'failed');
    await database.jobs.bulkPut(waiting.map((j) => ({ ...j, status: 'done' as const })));

    // Training items: new ones are added; the same item gets the results it is missing, and the
    // schedule of whichever side practised it last.
    const items = (file.trainingItems ?? []).filter((t) => t?.id && Array.isArray(t.history));
    const mine = await database.trainingItems.bulkGet(items.map((t) => t.id));
    const merged: TrainingItem[] = [];
    items.forEach((t, i) => {
      const here = mine[i];
      if (!here) {
        result.trainingItemsAdded++;
        merged.push(t);
        return;
      }
      const seen = new Set(here.history.map((h) => h.at));
      const history = [...here.history, ...t.history.filter((h) => !seen.has(h.at))].sort((a, b) =>
        a.at.localeCompare(b.at),
      );
      if (history.length === here.history.length) return;
      const newer = t.updatedAt > here.updatedAt ? t : here;
      merged.push({ ...newer, history });
    });
    await database.trainingItems.bulkPut(merged);
  });
  return result;
}
