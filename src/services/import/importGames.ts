import { db as defaultDb, type ChessCoachDb } from '../../db/db';
import { requestPersistentStorage } from '../../db/persist';
import type {
  Color,
  ExclusionReason,
  Game,
  Id,
  ImportBatch,
  ImportFilters,
  ImportOutcome,
} from '../../model/types';
import { normalizedGameKey, sha256Hex, uuidV5 } from '../pgn/hash';
import { fieldsFromHeaders, type HeaderFields } from '../pgn/headers';
import { parseGames, type ParsedGame, type ParseError } from '../pgn/parse';
import { mainline } from '../pgn/tree';
import { SHORT_GAME_PLIES } from './config';

/** Why a game was not imported, or was imported without statistics. */
export type ImportReason = ParseError['kind'] | 'variant' | 'filtered';

/** One line of the summary: every game in the text gets exactly one. */
export interface ImportItem {
  index: number;
  outcome: ImportOutcome;
  /** For 'error' and 'skipped'. */
  reason?: ImportReason;
  /** For an illegal move: "7. Nxe5". */
  move?: string;
  /** Imported, but left out of the statistics. */
  excluded?: ExclusionReason;
  /** An imported game that had been deleted and came back. */
  restored?: boolean;
  gameId?: Id;
  white?: string;
  black?: string;
}

export interface ImportResult {
  batch: ImportBatch;
  items: ImportItem[];
  /** Set when no username is saved yet and one name appears in every game. */
  suggestedUsername: string | null;
}

export interface ImportOptions {
  /** 'manual': a game played here against the bot (A5). */
  source: 'paste' | 'file' | 'chesscom' | 'manual';
  fileName?: string;
  filters: ImportFilters;
  /** The user's Chess.com name: decides userColor. */
  username: string | null;
  now?: Date;
  /** How the text is read: here (default, fine for a few games) or parseInWorker for files. */
  parse?: (
    text: string,
    onProgress: (fraction: number) => void,
  ) => ParsedGame[] | Promise<ParsedGame[]>;
  /** Reading (in the worker), then checking and saving the games. Fraction 0–1. */
  onProgress?: (progress: ImportProgress) => void;
}

export interface ImportProgress {
  phase: 'read' | 'save';
  fraction: number;
}

/** Filters that let every game through: used for a single pasted game. */
export const NO_FILTERS: ImportFilters = {
  speeds: [],
  skipVariants: false,
  importFilteredWithoutStats: false,
};

export function colorOf(
  fields: Pick<Game, 'white' | 'black'>,
  username: string | null,
): Color | null {
  if (!username) return null;
  const name = username.trim().toLowerCase();
  if (fields.white.toLowerCase() === name) return 'white';
  if (fields.black.toLowerCase() === name) return 'black';
  return null;
}

/** The one name found in every game, if there is exactly one (case ignored). */
export function suggestUsername(games: Pick<Game, 'white' | 'black'>[]): string | null {
  if (games.length === 0) return null;
  const names = (g: Pick<Game, 'white' | 'black'>) =>
    [g.white, g.black].filter(Boolean).map((n) => n.toLowerCase());
  const [first, ...rest] = games;
  const common = new Set(names(first!).filter((n) => rest.every((g) => names(g).includes(n))));
  if (common.size !== 1) return null;
  const [lower] = common;
  // Keep the spelling from the file.
  return [first!.white, first!.black].find((n) => n.toLowerCase() === lower) ?? null;
}

/** True when the game passes the date and time-control filters. A missing date passes. */
function passesFilters(f: HeaderFields, filters: ImportFilters): boolean {
  if (filters.speeds.length > 0 && !filters.speeds.includes(f.speed)) return false;
  if (f.date) {
    if (filters.dateFrom && f.date < filters.dateFrom) return false;
    if (filters.dateTo && f.date > filters.dateTo) return false;
  }
  return true;
}

/**
 * Imports every game in a PGN text (spec 5.3, 5.4).
 *
 * Each game gets exactly one outcome, so the counts add up to the number of games:
 *  - error:     the PGN could not be read (illegal move, impossible position)
 *  - skipped:   a variant (when skipVariants) or outside the filters (unless importFilteredWithoutStats)
 *  - duplicate: already in the library, or earlier in the same text
 *  - imported:  stored. Variants, filtered and very short games are stored with excludedFromStats.
 *               A deleted game that comes back is restored (deletedAt cleared).
 */
export async function importGames(
  text: string,
  options: ImportOptions,
  database: ChessCoachDb = defaultDb,
): Promise<ImportResult> {
  const now = (options.now ?? new Date()).toISOString();
  const batchId = crypto.randomUUID();
  const report = options.onProgress ?? (() => undefined);
  const parse = options.parse ?? parseGames;
  const parsed = await parse(text, (fraction) => report({ phase: 'read', fraction }));
  const items: ImportItem[] = [];
  const candidates: { item: ImportItem; game: Game }[] = [];

  // 1. Read, classify and hash every game. Done before the database transaction:
  //    Web Crypto awaits inside a Dexie transaction would end it early.
  for (const [i, p] of parsed.entries()) {
    report({ phase: 'save', fraction: i / Math.max(1, parsed.length) });
    if (!p.ok) {
      items.push({
        index: p.index,
        outcome: 'error',
        reason: p.error.kind,
        move: p.error.kind === 'illegal-move' ? p.error.move : undefined,
      });
      continue;
    }
    const fields = fieldsFromHeaders(p.headers);
    const item: ImportItem = {
      index: p.index,
      outcome: 'imported',
      white: fields.white,
      black: fields.black,
    };
    items.push(item);

    let excluded: ExclusionReason | undefined;
    if (fields.variant !== 'standard') {
      if (options.filters.skipVariants) {
        Object.assign(item, { outcome: 'skipped', reason: 'variant' });
        continue;
      }
      excluded = 'variant';
    } else if (!passesFilters(fields, options.filters)) {
      if (!options.filters.importFilteredWithoutStats) {
        Object.assign(item, { outcome: 'skipped', reason: 'filtered' });
        continue;
      }
      excluded = 'filtered';
    }

    const moves = mainline(p.tree);
    if (!excluded && moves.length < SHORT_GAME_PLIES) excluded = 'too-short';

    const pgnHash = await sha256Hex(
      normalizedGameKey(
        p.headers,
        moves.map((m) => m.uci),
      ),
    );
    const game: Game = {
      ...fields,
      id: await uuidV5(pgnHash),
      pgnOriginal: p.pgn,
      pgnHash,
      source: options.source,
      userColor: colorOf(fields, options.username),
      excludedFromStats: excluded !== undefined,
      exclusionReason: excluded,
      importBatchId: batchId,
      tags: [],
      ownerId: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    item.gameId = game.id;
    item.excluded = excluded;
    candidates.push({ item, game });
  }

  const isFirstImport = (await database.games.count()) === 0;

  // 2. Store: new games, restore deleted ones, mark the rest as duplicates.
  const counts = { imported: 0, duplicates: 0, errors: 0, skipped: 0 };
  const batch: ImportBatch = {
    id: batchId,
    fileName: options.fileName,
    startedAt: now,
    filters: options.filters,
    counts,
    items: [],
  };

  await database.transaction('rw', database.games, database.importBatches, async () => {
    const existing = await database.games
      .where('pgnHash')
      .anyOf(candidates.map((c) => c.game.pgnHash))
      .toArray();
    const byHash = new Map(existing.map((g) => [g.pgnHash, g]));
    const seen = new Set<string>();
    const toAdd: Game[] = [];
    const toRestore: Game[] = [];

    for (const { item, game } of candidates) {
      const old = byHash.get(game.pgnHash);
      if (seen.has(game.pgnHash) || (old && old.deletedAt === null)) {
        item.outcome = 'duplicate';
        item.excluded = undefined;
        item.gameId = old?.id ?? game.id;
      } else if (old) {
        item.restored = true;
        item.gameId = old.id;
        toRestore.push({ ...old, deletedAt: null, updatedAt: now });
      } else {
        toAdd.push(game);
      }
      seen.add(game.pgnHash);
    }

    await database.games.bulkAdd(toAdd);
    await database.games.bulkPut(toRestore);

    for (const item of items) {
      if (item.outcome === 'imported') counts.imported++;
      else if (item.outcome === 'duplicate') counts.duplicates++;
      else if (item.outcome === 'error') counts.errors++;
      else counts.skipped++;
    }
    batch.items = items.map(({ index, outcome, reason, move, gameId }) => ({
      index,
      outcome,
      reason: move ? `${reason}: ${move}` : reason,
      gameId,
    }));
    batch.finishedAt = new Date().toISOString();
    await database.importBatches.add(batch);
  });

  if (isFirstImport && counts.imported > 0) void requestPersistentStorage();

  const okGames = candidates.map((c) => c.game);
  return {
    batch,
    items,
    suggestedUsername: options.username ? null : suggestUsername(okGames),
  };
}

/**
 * After the user saves a username: fill userColor in games that were imported without one.
 * Returns how many games changed.
 */
export async function fillUserColors(
  username: string,
  database: ChessCoachDb = defaultDb,
): Promise<number> {
  const now = new Date().toISOString();
  return database.transaction('rw', database.games, async () => {
    const games = await database.games.filter((g) => g.userColor === null).toArray();
    const changed = games
      .map((g) => ({ ...g, userColor: colorOf(g, username) }))
      .filter((g) => g.userColor !== null)
      .map((g) => ({ ...g, updatedAt: now }));
    await database.games.bulkPut(changed);
    return changed.length;
  });
}
