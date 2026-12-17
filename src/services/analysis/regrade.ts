/**
 * Grades old analyses again when the rules change (ALGORITHM_VERSION, spec 8.6): from the saved
 * evals, without the engine. Cheap: a few milliseconds a game.
 */
import { db as defaultDb, type ChessCoachDb } from '../../db/db';
import { ALGORITHM_VERSION } from '../engine/config';
import { parseGames } from '../pgn/parse';
import { mainline } from '../pgn/tree';
import { findOpening, loadBook } from '../openings/openings';
import { deriveAnalysis, saveAccuracy, saveOpening } from './analyseGame';

/** Returns how many analyses were graded again. */
export async function regradeOld(database: ChessCoachDb = defaultDb): Promise<number> {
  const old = await database.analyses
    .filter((a) => (a.algorithmVersion ?? 0) < ALGORITHM_VERSION)
    .toArray();
  if (old.length === 0) return 0;
  const book = await loadBook();
  let done = 0;
  for (const analysis of old) {
    const game = await database.games.get(analysis.gameId);
    const [parsed] = game ? parseGames(game.pgnOriginal) : [];
    if (!game || !parsed?.ok) continue;
    const line = mainline(parsed.tree);
    if (analysis.positions.length > line.length) continue;
    const opening = findOpening(line, book);
    await saveOpening(game, opening, database);
    const graded = deriveAnalysis(
      analysis,
      line,
      game.userColor,
      opening.bookPlies,
      game.timeControl,
    );
    await database.analyses.put(graded);
    await saveAccuracy(game, graded, database);
    done++;
  }
  return done;
}
