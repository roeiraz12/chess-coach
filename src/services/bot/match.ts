/**
 * Bot against bot (A5, spec acceptance): the same opponent against two levels, to check that a
 * low level gives away much more material than a high one. Used by the lab page and its e2e
 * test with the real engine; the random source is seeded so a run can be repeated.
 */
import type { EngineService } from '../engine/engineService';
import { balance } from '../facts/board';
import { positionOf, turnOf } from '../game/position';
import { botMove, type Random } from './bot';
import { endOf, nodesOf, START_FEN, withMove, type BotGame } from './game';
import type { BotLevel } from './levels';

/** A small seeded random source (mulberry32). */
export function seeded(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface MatchResult {
  moves: string[];
  /** White's material minus Black's at the end, in pawns; mate counts as ±40. */
  whiteBalance: number;
}

export async function playMatch(options: {
  white: BotLevel;
  black: BotLevel;
  plies: number;
  engine: Pick<EngineService, 'analyse'>;
  random: Random;
}): Promise<MatchResult> {
  let game: BotGame = {
    id: 'match',
    level: options.white,
    userColor: 'white',
    safety: false,
    startFen: START_FEN,
    moves: [],
    startedAt: '',
  };
  for (let i = 0; i < options.plies; i++) {
    const nodes = nodesOf(game);
    if (endOf(nodes)) break;
    const fen = nodes[nodes.length - 1]!.fen;
    const level = turnOf(fen) === 'white' ? options.white : options.black;
    const uci = await botMove(fen, level, options.engine, options.random);
    const next = uci ? withMove(game, uci) : null;
    if (!next) break;
    game = next;
  }
  const nodes = nodesOf(game);
  const end = endOf(nodes);
  const pos = positionOf(nodes[nodes.length - 1]!.fen)!;
  const whiteBalance =
    end?.reason === 'mate' ? (end.winner === 'white' ? 40 : -40) : balance(pos, 'white');
  return { moves: game.moves, whiteBalance };
}
