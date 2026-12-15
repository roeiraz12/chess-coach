/**
 * Grades old analyses again when the rules change (ALGORITHM_VERSION, spec 8.6): from the saved
 * evals, without the engine. Cheap: a few milliseconds a game.
 */
import { db as defaultDb, type ChessCoachDb } from '../../db/db';
import { ALGORITHM_VERSION } from '../engine/config';
import { parseGames } from '../pgn/parse';
import { mainline } from '../pgn/tree';
import { deriveAnalysis } from './analyseGame';

/** Returns how many analyses were graded again. */
export async function regradeOld(database: ChessCoachDb = defaultDb): Promise<number> {
  const old = await database.analyses
    .filter((a) => (a.algorithmVersion ?? 0) < ALGORITHM_VERSION)
    .toArray();
  let done = 0;
  for (const analysis of old) {
    const game = await database.games.get(analysis.gameId);
    const [parsed] = game ? parseGames(game.pgnOriginal) : [];
    if (!game || !parsed?.ok) continue;
    const line = mainline(parsed.tree);
    if (analysis.positions.length > line.length) continue;
    await database.analyses.put(deriveAnalysis(analysis, line, game.userColor));
    done++;
  }
  return done;
}
