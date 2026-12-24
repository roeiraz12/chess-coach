/**
 * Bot levels (spec 10.1, A5, ADR-0016). Stockfish's own UCI_Elo does not go below about 1320,
 * too strong for beginners, so levels 1–8 are weakened in our code: fewer nodes, and a chance
 * to play a weaker candidate or a random legal move. "Strong" is the engine at full strength.
 * The Elo numbers are estimates until calibrated (shown with ≈).
 */
export type BotLevel = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export interface BotConfig {
  /** Nodes for the search, and how many candidate moves it returns. */
  nodes: number;
  multiPv: number;
  /** Chance of a random legal move (a blunder on purpose). */
  randomMove: number;
  /** Chance of a weaker candidate, and how much worse (win% points) it may be. */
  weakerMove: number;
  maxDrop: number;
  /** Estimated rating, shown as "≈". */
  elo: number;
}

export const BOT_LEVELS: Record<BotLevel, BotConfig> = {
  1: { nodes: 1_000, multiPv: 5, randomMove: 0.5, weakerMove: 0.4, maxDrop: 100, elo: 250 },
  2: { nodes: 2_000, multiPv: 5, randomMove: 0.35, weakerMove: 0.4, maxDrop: 60, elo: 400 },
  3: { nodes: 5_000, multiPv: 5, randomMove: 0.25, weakerMove: 0.4, maxDrop: 40, elo: 550 },
  4: { nodes: 10_000, multiPv: 4, randomMove: 0.15, weakerMove: 0.35, maxDrop: 30, elo: 700 },
  5: { nodes: 20_000, multiPv: 4, randomMove: 0.08, weakerMove: 0.3, maxDrop: 20, elo: 900 },
  6: { nodes: 50_000, multiPv: 3, randomMove: 0.04, weakerMove: 0.25, maxDrop: 12, elo: 1100 },
  7: { nodes: 100_000, multiPv: 3, randomMove: 0.01, weakerMove: 0.2, maxDrop: 8, elo: 1300 },
  8: { nodes: 200_000, multiPv: 3, randomMove: 0, weakerMove: 0.1, maxDrop: 5, elo: 1500 },
  9: { nodes: 1_000_000, multiPv: 1, randomMove: 0, weakerMove: 0, maxDrop: 0, elo: 2500 },
};

export const BOT_LEVEL_ORDER: BotLevel[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];
export const STRONG: BotLevel = 9;
