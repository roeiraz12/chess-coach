/**
 * Engine settings in one place (ADR-0003, ADR-0004).
 * Levels are nodes per position, not time, so the same game gets the same evals on every device.
 */
import type { AnalysisProfile, EngineId } from '../../model/types';

export const ENGINE_DIR = '/engine/sf-19.0.1/';
export const ENGINE_FILE = 'stockfish-19-lite-single.js';
export const ENGINE_HASH_MB = 16;

/** Identity stored with every analysis. The NNUE net name is read from the engine at start. */
export const ENGINE_BASE: Omit<EngineId, 'nnueNet'> = {
  name: 'stockfish',
  version: '19.0.1',
  build: 'lite-single',
};

/** Nodes per position. Changing a number means a new analysis (its id depends on the profile). */
export const LEVEL_NODES: Record<AnalysisProfile, number> = {
  fast: 100_000,
  balanced: 200_000,
  deep: 400_000,
};

/** Order for the ▼ simpler / ▲ deeper arrows (lesson 15). */
export const LEVEL_ORDER: AnalysisProfile[] = ['fast', 'balanced', 'deep'];

/** Pass 2 re-checks a position when White's or Black's win% dropped by at least this much. Tuned in A3. */
export const CRITICAL_DROP_PCT = 10;

/** Lines shown in pass 2 (spec 8.2). */
export const PASS2_MULTIPV = 3;

/** A search that has not answered after this long means the engine is stuck: restart it. */
export const SEARCH_TIMEOUT_MS = 120_000;

/**
 * Bumped when what is computed from the evals changes (grades, accuracy, book), so old analyses
 * are graded again from their saved evals, without the engine (8.6).
 * 1: A2, evals only. 2: A3.1, grades and Lichess-style accuracy.
 * 3: A3.1, each side's accuracy also kept on the game (for the library).
 * 4: A3.1, the engine's own move is graded best whatever the evals say (undone in 5).
 * 5: A3.1, graded like Lichess (owner's decision): by the win% drop only, Lichess's mate rules,
 *    missed win a mark on top of the grade.
 * 6: A3.2, key moments, good moments and time per move.
 * 7: "best" (★) only for the engine's own move; a near-equal move is "excellent".
 * 8: time marks on the time chart: rushed mistakes and long thinks that still went wrong.
 * 9: at most 5 good moments, the ones whose win% changed best.
 * 10: A4.1 facts per move of the user's: tactical tags, opportunities, opening principles,
 *     game phase (the engine's threat on mistakes only in new analyses: it needs the engine).
 * 11: what can be taken is judged by legal captures and exchanges played out; pins that matter.
 */
export const ALGORITHM_VERSION = 11;

/**
 * Game summary thresholds (spec 6.5, 20; owner's choices for A3.2).
 * Key moments: the user's own moves that cost the most, at most `keyMax`, each at least an
 * inaccuracy's worth. Good moments: an only move, or a best / excellent move when the user's
 * win% was below `difficultWinPct` (the same "difficult position" the profile uses in A6).
 */
export const MOMENTS = { keyMax: 5, keyMinDrop: 5, goodMax: 5, difficultWinPct: 20 } as const;

/** In time pressure: under this share of the base time, but never under `minMs` (owner's choice). */
export const TIME_PRESSURE = { fraction: 0.1, minMs: 30_000 } as const;

/**
 * Marks on the time chart (owner's choice of the two ideas, A3.2): a mistake or worse made
 * - "rushed": fast for this player in this game, with time on the clock;
 * - "long": after a long think, which still went wrong.
 * Measured against the user's median think in the game (book and time-pressure moves left
 * out); with fewer than `minMovesForMedian` such moves, base time / 60 stands in for it.
 * In the first 5 moves a rushed mark needs a blunder's drop. At most `maxMarks`, biggest drop first.
 */
export const TIME_MARKS = {
  minDrop: 10,
  rushedFraction: 0.5,
  rushedMinMs: 3_000,
  longFraction: 2.5,
  longMinMs: 25_000,
  minMovesForMedian: 12,
  earlyPlies: 10,
  earlyMinDrop: 15,
  maxMarks: 3,
} as const;

/**
 * Game phase by the pieces left (spec 6.4): non-pawn material of both sides together, in pawns
 * (the start is 62). Opening while early and nearly all pieces are on; endgame when few are left.
 */
export const PHASE = { openingMaxPly: 20, openingMinPieces: 54, endgameMaxPieces: 26 } as const;

/**
 * Opening principles (spec 6.4), by the user's move number. The queen out before move
 * `earlyQueenBy` with two or more minor pieces at home; the same piece moved twice up to move
 * `samePieceBy` with minor pieces still at home; not castled by move `castleBy`; a pawn in front
 * of the castled king pushed up to move `shieldBy`.
 */
export const OPENING_PRINCIPLES = {
  earlyQueenBy: 6,
  samePieceBy: 10,
  castleBy: 12,
  shieldBy: 20,
} as const;

/**
 * Opportunities (spec 11.2). An attacking one: the best move is a tactic, and its line mates
 * within `mateMoves` of the user's moves or wins at least `minGain` pawns net within `gainMoves`,
 * against the balance before the opponent's last move (so a plain recapture is not one). Found
 * if the user's line comes within `foundSlack` of that. A defensive one (a threat found in code)
 * is stopped if the user is not mated and loses at most `defenseSlack` within `gainMoves`.
 */
export const OPPORTUNITY = {
  mateMoves: 3,
  minGain: 3,
  gainMoves: 4,
  foundSlack: 1,
  defenseSlack: 1,
} as const;

/**
 * "Find a better move" (spec 4.3, A4.2): a try is accepted when it loses less than `acceptDrop`
 * win% points against the best move (owner's choice: close to the best counts). A try outside
 * the saved lines is checked by the engine with `tryNodes`.
 */
export const TRAINING = { acceptDrop: 5, tryNodes: 150_000 } as const;

/**
 * Player profile (spec 11, A6; defaults from the spec's open-decisions table, accepted by the
 * owner). `minGames`: fewer analysed games → a small-sample warning and no conclusions.
 * A theme is a strength or weakness only with `minOpportunities` of its own, and when its rate is
 * `markGap` points above or below the user's overall rate of the same kind (attack / defense).
 * Trend: the last `trendWindow` opportunities of a theme against the ones before (lesson 28),
 * "improving" / "worse" past `trendChange` points. Winning / lost: the user's win% past these
 * (the missed-win line of the grades, and the difficult position of the good moments).
 */
export const PROFILE = {
  minGames: 10,
  minOpportunities: 8,
  markGap: 15,
  trendWindow: 8,
  trendChange: 15,
  winningPct: 80,
  losingPct: 20,
  top: 3,
  practiceSize: 5,
  /** Home: the last 10 games' average accuracy against the 10 before, in points. */
  accuracyChange: 3,
} as const;
