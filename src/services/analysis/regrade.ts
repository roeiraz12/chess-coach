/**
 * Derives saved analyses again from their saved evals, without the engine: when the rules change
 * (ALGORITHM_VERSION, spec 8.6) or when the user's color in a game becomes known. Cheap: a few
 * milliseconds a game.
 */
import { db as defaultDb, type ChessCoachDb } from '../../db/db';
import type { GameAnalysis } from '../../model/types';
import { ALGORITHM_VERSION } from '../engine/config';
import { parseGames } from '../pgn/parse';
import { mainline } from '../pgn/tree';
import { findOpening, loadBook, type Book } from '../openings/openings';
import { deriveAnalysis, saveAccuracy, saveOpening } from './analyseGame';
import { saveStats } from '../profile/stats';

const isOld = (a: GameAnalysis) => (a.algorithmVersion ?? 0) < ALGORITHM_VERSION;

/**
 * One game, in one transaction: the analysis queue saves the same records at the same time, so
 * the records are read here, just before they are written, and never written from an older copy.
 * Returns how many analyses were derived again.
 */
async function deriveGame(
  gameId: string,
  which: (a: GameAnalysis) => boolean,
  book: Book,
  database: ChessCoachDb,
): Promise<number> {
  const tables = [database.games, database.analyses, database.gameStats];
  return database.transaction('rw', tables, async () => {
    const game = await database.games.get(gameId);
    const [parsed] = game ? parseGames(game.pgnOriginal) : [];
    if (!game || !parsed?.ok) return 0;
    const line = mainline(parsed.tree);
    const opening = findOpening(line, book);

    const complete: GameAnalysis[] = [];
    let done = 0;
    for (let a of await database.analyses.where('gameId').equals(gameId).toArray()) {
      if (which(a) && a.positions.length <= line.length) {
        a = deriveAnalysis(a, line, game.userColor, opening.bookPlies, game.timeControl);
        await database.analyses.put(a);
        await saveStats(a, game, database);
        done++;
      }
      if (a.status === 'complete') complete.push(a);
    }
    if (done === 0) return 0;
    await saveOpening(game, opening, database);
    // Analysed at several levels: the level finished last gives the game its accuracy, the same
    // as after an analysis (updatedAt is when it finished; deriving does not change it).
    const last = complete.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    if (last) await saveAccuracy(game, last, database);
    return done;
  });
}

/** Every saved analysis of one game again, with the user's color the game has now. */
export async function regradeGame(
  gameId: string,
  database: ChessCoachDb = defaultDb,
): Promise<void> {
  await deriveGame(gameId, () => true, await loadBook(), database);
}

/** Analyses from before the current rules. Returns how many were graded again. */
export async function regradeOld(database: ChessCoachDb = defaultDb): Promise<number> {
  // Only the ids are kept: the analyses themselves are read one game at a time.
  const games = new Set<string>();
  await database.analyses.filter(isOld).each((a) => void games.add(a.gameId));
  if (games.size === 0) return 0;
  const book = await loadBook();
  let done = 0;
  for (const gameId of games) done += await deriveGame(gameId, isOld, book, database);
  return done;
}
