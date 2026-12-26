/**
 * A game against the bot (A5): the settings and the moves, kept on the device so a reload
 * continues it. The moves become tree nodes (like a game's main line) for the board,
 * the sounds and the PGN. Chess rules and the end of the game come from chessops.
 */
import type { Color, GameResult } from '../../model/types';
import { positionKey } from '../analysis/analyseGame';
import { playUserMove, positionOf } from '../game/position';
import type { TreeNode } from '../pgn/tree';
import type { BotLevel } from './levels';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export interface BotGame {
  id: string;
  level: BotLevel;
  userColor: Color;
  /** The piece-safety arrows (spec 10.2). */
  safety: boolean;
  startFen: string;
  moves: string[];
  startedAt: string;
  /** Set once the finished game is in the library. */
  savedGameId?: string;
  /** After "back" the bot waits on its turn until the user moves on (owner's ask). */
  paused?: boolean;
}

export type EndReason = 'mate' | 'stalemate' | 'insufficient' | 'fifty' | 'repetition';
export interface GameEnd {
  result: GameResult;
  reason: EndReason;
  winner?: Color;
}

const rootOf = (fen: string): TreeNode => ({
  id: 'root',
  parentId: null,
  ply: 0,
  san: '',
  uci: '',
  fen,
  moveNumber: '',
  nags: [],
  children: [],
});

/** The game's nodes: the start, then one per move. A move that is not legal ends the list. */
export function nodesOf(game: Pick<BotGame, 'startFen' | 'moves'>): TreeNode[] {
  const nodes = [rootOf(game.startFen)];
  for (const [i, uci] of game.moves.entries()) {
    const node = playUserMove(nodes[i]!, uci.slice(0, 2), uci.slice(2), false, `m${i + 1}`);
    if (!node) break;
    nodes.push(node);
  }
  return nodes;
}

/** The game with one more move, or null if it is not legal. `uci` may carry a promotion. */
export function withMove(game: BotGame, uci: string): BotGame | null {
  const nodes = nodesOf(game);
  const node = playUserMove(nodes[nodes.length - 1]!, uci.slice(0, 2), uci.slice(2), false, 'x');
  return node ? { ...game, moves: [...game.moves, node.uci], paused: undefined } : null;
}

/**
 * "Back": one move, the user's or the bot's (owner's ask). The bot then waits, so the user can
 * go further back or play on from here.
 */
export function takeback(game: BotGame): BotGame {
  if (game.moves.length === 0) return game;
  return { ...game, moves: game.moves.slice(0, -1), paused: true };
}

/** Whether the game is over, and how. */
export function endOf(nodes: TreeNode[]): GameEnd | undefined {
  const last = nodes[nodes.length - 1]!;
  const pos = positionOf(last.fen);
  if (!pos) return undefined;
  if (pos.isCheckmate()) {
    const winner: Color = pos.turn === 'white' ? 'black' : 'white';
    return { result: winner === 'white' ? '1-0' : '0-1', reason: 'mate', winner };
  }
  if (pos.isStalemate()) return { result: '1/2-1/2', reason: 'stalemate' };
  if (pos.isInsufficientMaterial()) return { result: '1/2-1/2', reason: 'insufficient' };
  if (pos.halfmoves >= 100) return { result: '1/2-1/2', reason: 'fifty' };
  const key = positionKey(last.fen);
  if (nodes.filter((n) => positionKey(n.fen) === key).length >= 3)
    return { result: '1/2-1/2', reason: 'repetition' };
  return undefined;
}

// ---------- kept on the device ----------

const GAME_KEY = 'chess-coach:bot-game';
const SETUP_KEY = 'chess-coach:bot-setup';

export type BotSetup = Pick<BotGame, 'level' | 'safety'> & { color: Color | 'random' };
export const DEFAULT_SETUP: BotSetup = { level: 2, color: 'white', safety: true };

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode: the game lasts until the page closes.
  }
}

export const loadBotGame = () => read<BotGame>(GAME_KEY);
export const saveBotGame = (g: BotGame | null) => write(GAME_KEY, g);
export const loadSetup = () => read<BotSetup>(SETUP_KEY) ?? DEFAULT_SETUP;
export const saveSetup = (s: BotSetup) => write(SETUP_KEY, s);

/** A new game from the setup ("random" picks the color here). */
export function newGame(setup: BotSetup, now: Date = new Date(), random = Math.random): BotGame {
  return {
    id: `bot-${now.toISOString()}`,
    level: setup.level,
    userColor: setup.color === 'random' ? (random() < 0.5 ? 'white' : 'black') : setup.color,
    safety: setup.safety,
    startFen: START_FEN,
    moves: [],
    startedAt: now.toISOString(),
  };
}
