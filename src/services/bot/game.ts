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
  /** The engine's eval bar beside the board while playing (owner's ask). */
  evalBar?: boolean;
  /** A game on the clock (owner's ask, so the analysis can look at the time). */
  clock?: BotClock;
}

/** Sudden death: each side has the same time for the whole game, no increment. */
export interface BotClock {
  initialMs: number;
  /** The mover's time left after each move, in move order (becomes [%clk] in the PGN). */
  left: number[];
  /** When the side to move started thinking (ms since 1970). */
  since: number;
  /** The side whose time ran out. */
  flag?: Color;
}

export type EndReason = 'mate' | 'stalemate' | 'insufficient' | 'fifty' | 'repetition' | 'time';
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

/** Who made move number `i` (0-based) of the game. */
function moverAt(game: Pick<BotGame, 'startFen'>, i: number): Color {
  const first: Color = game.startFen.split(' ')[1] === 'b' ? 'black' : 'white';
  return i % 2 === 0 ? first : first === 'white' ? 'black' : 'white';
}

/** `color`'s time after their last move (the start time before it). */
function leftAfterMoves(game: BotGame, clock: BotClock, color: Color): number {
  for (let i = clock.left.length - 1; i >= 0; i--) {
    if (moverAt(game, i) === color) return clock.left[i]!;
  }
  return clock.initialMs;
}

/**
 * `color`'s time on the clock at `now`. The side to move loses time while it thinks, but not
 * the bot while it waits after "back", and nobody once the game is over.
 */
export function clockLeft(
  game: BotGame,
  color: Color,
  now: number,
  over = false,
): number | undefined {
  const clock = game.clock;
  if (!clock) return undefined;
  if (clock.flag === color) return 0;
  const left = leftAfterMoves(game, clock, color);
  const toMove = moverAt(game, game.moves.length);
  const running =
    !over && !clock.flag && toMove === color && !(game.paused && color !== game.userColor);
  return running ? Math.max(0, left - (now - clock.since)) : left;
}

/** The game once the side to move ran out of time at `now`, or undefined while there is time. */
export function withFlag(game: BotGame, now: number): BotGame | undefined {
  const toMove = moverAt(game, game.moves.length);
  if (!game.clock || game.clock.flag || clockLeft(game, toMove, now) !== 0) return undefined;
  return { ...game, clock: { ...game.clock, flag: toMove } };
}

/** The end by the clock: the side out of time loses. */
export function timeEnd(game: BotGame): GameEnd | undefined {
  const flag = game.clock?.flag;
  if (!flag) return undefined;
  const winner: Color = flag === 'white' ? 'black' : 'white';
  return { result: winner === 'white' ? '1-0' : '0-1', reason: 'time', winner };
}

/** The game with one more move, or null if it is not legal. `uci` may carry a promotion. */
export function withMove(game: BotGame, uci: string, now: number = Date.now()): BotGame | null {
  const nodes = nodesOf(game);
  const node = playUserMove(nodes[nodes.length - 1]!, uci.slice(0, 2), uci.slice(2), false, 'x');
  if (!node) return null;
  const mover = moverAt(game, game.moves.length);
  const clock = game.clock && {
    ...game.clock,
    left: [...game.clock.left, clockLeft(game, mover, now)!],
    since: now,
  };
  return { ...game, moves: [...game.moves, node.uci], paused: undefined, clock };
}

/** The bot plays on after "back": its clock starts again from now. */
export function resume(game: BotGame, now: number = Date.now()): BotGame {
  return { ...game, paused: undefined, clock: game.clock && { ...game.clock, since: now } };
}

/**
 * "Back": one move, the user's or the bot's (owner's ask). The bot then waits, so the user can
 * go further back or play on from here.
 */
export function takeback(game: BotGame, now: number = Date.now()): BotGame {
  if (game.moves.length === 0) return game;
  const clock = game.clock && { ...game.clock, left: game.clock.left.slice(0, -1), since: now };
  return { ...game, moves: game.moves.slice(0, -1), paused: true, clock };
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

export type BotSetup = Pick<BotGame, 'level' | 'safety'> & {
  color: Color | 'random';
  /** Minutes each, or none (no clock). */
  minutes?: number | null;
  evalBar?: boolean;
};
export const DEFAULT_SETUP: BotSetup = {
  level: 2,
  color: 'white',
  safety: true,
  minutes: null,
  evalBar: false,
};
/** The clock's choices in the setup, in minutes (null = no clock). */
export const CLOCK_MINUTES = [null, 5, 10, 15] as const;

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
export const loadSetup = (): BotSetup => ({ ...DEFAULT_SETUP, ...read<BotSetup>(SETUP_KEY) });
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
    ...(setup.evalBar ? { evalBar: true } : {}),
    ...(setup.minutes
      ? { clock: { initialMs: setup.minutes * 60_000, left: [], since: now.getTime() } }
      : {}),
  };
}
