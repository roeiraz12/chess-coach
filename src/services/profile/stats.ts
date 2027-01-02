/**
 * The per-game summary the player profile reads (spec 11, A6): one small GameStats record for
 * each complete analysis, so the profile never reads the analyses themselves (ADR-0017).
 * Written when an analysis completes or is graded again; filled for older analyses on start.
 */
import { db as defaultDb, type ChessCoachDb } from '../../db/db';
import type { Color, Game, GameAnalysis, GamePhase, GameStats, MoveTally } from '../../model/types';
import { PROFILE } from '../engine/config';

const tally = (): MoveTally => ({ moves: 0, mistakes: 0, errors: 0 });

function count(t: MoveTally, classification: string | undefined) {
  t.moves++;
  if (classification === 'mistake' || classification === 'blunder') t.mistakes++;
  if (
    classification === 'inaccuracy' ||
    classification === 'mistake' ||
    classification === 'blunder'
  )
    t.errors++;
}

/** The summary of one analysis, or null when it cannot count for the profile. */
export function statsOf(analysis: GameAnalysis, userColor: Color | null): GameStats | null {
  if (analysis.status !== 'complete' || !userColor) return null;
  const mine = (whiteWinPct: number) => (userColor === 'white' ? whiteWinPct : 100 - whiteWinPct);
  const phases: Record<GamePhase, MoveTally> = {
    opening: tally(),
    middlegame: tally(),
    endgame: tally(),
  };
  const pressure = tally();
  const calm = tally();
  let spentMs = 0;
  let timedMoves = 0;
  let hasClock = false;
  const stats: GameStats = {
    id: analysis.id,
    gameId: analysis.gameId,
    profile: analysis.profile,
    engineBuild: analysis.engine.build,
    nnueNet: analysis.engine.nnueNet,
    algorithmVersion: analysis.algorithmVersion,
    analysisUpdatedAt: analysis.updatedAt,
    userColor,
    accuracy: userColor === 'white' ? analysis.accuracyWhite : analysis.accuracyBlack,
    phases,
    clock: null,
    opportunities: [],
    hanging: [],
    errors: [],
    principles: [],
    winningPly: null,
    losingPly: null,
  };

  for (const m of analysis.moves) {
    if (!m.isUserMove) continue;
    const c = m.classification;
    const costly = c === 'inaccuracy' || c === 'mistake' || c === 'blunder';
    for (const o of m.opportunities) stats.opportunities.push({ ...o, ply: m.ply });
    if (m.tags.includes('hanging-piece')) stats.hanging.push(m.ply);
    for (const flag of m.openingPrincipleFlags) stats.principles.push({ ply: m.ply, flag, costly });
    if (m.isBook) continue;
    if (costly) {
      stats.errors.push({
        ply: m.ply,
        positionKey: m.positionKey,
        playedUci: m.playedUci,
        classification: c,
      });
    }
    const before = mine(m.winPctBefore);
    if (m.phase && before > PROFILE.losingPct && before < PROFILE.winningPct) {
      count(phases[m.phase], c);
    }
    if (m.underTimePressure !== null) {
      hasClock = true;
      count(m.underTimePressure ? pressure : calm, c);
    }
    if (m.timeSpentMs !== undefined) {
      spentMs += m.timeSpentMs;
      timedMoves++;
    }
  }
  if (hasClock) stats.clock = { pressure, calm, spentMs, timedMoves };

  for (const p of analysis.positions) {
    if (p.ply === 0) continue;
    const w = mine(p.winPct);
    if (stats.winningPly === null && w >= PROFILE.winningPct) stats.winningPly = p.ply;
    if (stats.losingPly === null && w <= PROFILE.losingPct) stats.losingPly = p.ply;
  }
  return stats;
}

/**
 * Keeps the summary of one analysis in step with it: written when it counts, removed when it
 * does not (not complete, or the user's color is unknown). Call inside the transaction that
 * wrote the analysis, or right after it.
 */
export async function saveStats(
  analysis: GameAnalysis,
  game: Pick<Game, 'userColor'>,
  database: ChessCoachDb = defaultDb,
): Promise<void> {
  const stats = statsOf(analysis, game.userColor);
  if (stats) await database.gameStats.put(stats);
  else await database.gameStats.delete(analysis.id);
}

/**
 * Summaries for complete analyses that have none, or an older one: the analyses from before A6,
 * and those that came in a transfer file. Reads the ids first, then only the analyses it needs.
 * Returns how many summaries were written.
 */
export async function fillStats(database: ChessCoachDb = defaultDb): Promise<number> {
  const version = (a: {
    analysisUpdatedAt?: string;
    updatedAt?: string;
    algorithmVersion: number;
  }) => `${a.analysisUpdatedAt ?? a.updatedAt}|${a.algorithmVersion}`;
  const have = new Map<string, string>();
  await database.gameStats.each((s) => void have.set(s.id, version(s)));
  const missing: string[] = [];
  await database.analyses
    .filter((a) => a.status === 'complete' && have.get(a.id) !== version(a))
    .each((a) => void missing.push(a.id));
  let done = 0;
  for (const id of missing) {
    await database.transaction(
      'rw',
      database.analyses,
      database.games,
      database.gameStats,
      async () => {
        const analysis = await database.analyses.get(id);
        const game = analysis && (await database.games.get(analysis.gameId));
        if (!analysis || !game) return;
        await saveStats(analysis, game, database);
        done++;
      },
    );
  }
  return done;
}
