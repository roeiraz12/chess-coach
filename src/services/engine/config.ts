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
 */
export const ALGORITHM_VERSION = 7;

/**
 * Game summary thresholds (spec 6.5, 20; owner's choices for A3.2).
 * Key moments: the user's own moves that cost the most, at most `keyMax`, each at least an
 * inaccuracy's worth. Good moments: an only move, or a best / excellent move when the user's
 * win% was below `difficultWinPct` (the same "difficult position" the profile uses in A6).
 */
export const MOMENTS = { keyMax: 5, keyMinDrop: 5, difficultWinPct: 20 } as const;

/** In time pressure: under this share of the base time, but never under `minMs` (owner's choice). */
export const TIME_PRESSURE = { fraction: 0.1, minMs: 30_000 } as const;
