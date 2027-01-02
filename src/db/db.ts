import { Dexie, type EntityTable } from 'dexie';
import type {
  AnalysisJob,
  Game,
  TrainingItem,
  GameAnalysis,
  GameStats,
  ImportBatch,
  LocalProfile,
  UserSettings,
} from '../model/types';

/**
 * The local database (IndexedDB through Dexie). ADR-0005.
 *
 * Schema v1 (A1): games, importBatches, settings. Move trees are not stored in A1: the tree is
 * rebuilt from pgnOriginal when a game opens. The moveTrees table comes with saved variations (A5).
 *
 * Schema v2 (A2): analyses (one per game and level) and jobs (the background queue).
 *
 * Schema v3 (A4.2): trainingItems, one per position and wrong move (spec 4.4), with its results.
 *
 * Schema v4 (A6): gameStats, a small summary of each complete analysis for the player profile.
 * Filled from the existing analyses when the app opens (services/profile/stats.ts).
 *
 * Changing the schema later: add a new `this.version(n)` below the last one;
 * never edit an old version, or existing users lose their data.
 */
export class ChessCoachDb extends Dexie {
  games!: EntityTable<Game, 'id'>;
  importBatches!: EntityTable<ImportBatch, 'id'>;
  settings!: EntityTable<LocalProfile, 'id'>;
  analyses!: EntityTable<GameAnalysis, 'id'>;
  jobs!: EntityTable<AnalysisJob, 'id'>;
  trainingItems!: EntityTable<TrainingItem, 'id'>;
  gameStats!: EntityTable<GameStats, 'id'>;

  constructor(name = 'chess-coach') {
    super(name);
    // Only indexed fields are listed: first the primary key, & = unique.
    this.version(1).stores({
      games: 'id, &pgnHash, date, importBatchId',
      importBatches: 'id, startedAt',
      settings: 'id',
    });
    // New tables only, so no upgrade function is needed. [a+b] = compound index.
    this.version(2).stores({
      analyses: 'id, gameId, [gameId+profile]',
      jobs: 'id, gameId, status, priority',
    });
    this.version(3).stores({
      trainingItems: 'id, positionKey, sourceGameId, srs.due',
    });
    this.version(4).stores({
      gameStats: 'id, gameId',
    });
  }
}

export const db = new ChessCoachDb();

/** Defaults from the spec and lesson 6: figurine notation, inaccuracies shown, Balanced. */
export const DEFAULT_SETTINGS: UserSettings = {
  moveNotation: 'figurine',
  showInaccuracies: true,
  analysisProfile: 'balanced',
  boardTheme: 'brown',
  pieceSet: 'cburnett',
  sounds: true,
  pieceSafety: true,
  importDefaults: { speeds: [], skipVariants: true, importFilteredWithoutStats: false },
};

export function defaultProfile(): LocalProfile {
  return {
    id: 'me',
    chessUsername: null,
    settings: DEFAULT_SETTINGS,
    updatedAt: new Date().toISOString(),
  };
}

export async function getProfile(database: ChessCoachDb = db): Promise<LocalProfile> {
  return (await database.settings.get('me')) ?? defaultProfile();
}

export async function saveProfile(
  change: Partial<Omit<LocalProfile, 'id' | 'updatedAt'>>,
  database: ChessCoachDb = db,
): Promise<LocalProfile> {
  return database.transaction('rw', database.settings, async () => {
    const next: LocalProfile = {
      ...(await getProfile(database)),
      ...change,
      id: 'me',
      updatedAt: new Date().toISOString(),
    };
    await database.settings.put(next);
    return next;
  });
}

/** Games the user sees: soft-deleted games (deletedAt set) stay in the table for re-import. */
export async function liveGames(database: ChessCoachDb = db): Promise<Game[]> {
  return database.games.filter((g) => g.deletedAt === null).toArray();
}
