/**
 * The bot's move (A5): the engine's candidates, then a choice by level (levels.ts).
 * The choice is a pure function with the random source passed in, so tests are exact.
 */
import { makeUci } from 'chessops/util';
import type { EngineLine } from '../../model/types';
import type { EngineService } from '../engine/engineService';
import { winPct } from '../engine/uci';
import { legalMoves } from '../facts/board';
import { positionOf, turnOf } from '../game/position';
import { BOT_LEVELS, type BotConfig, type BotLevel } from './levels';

export type Random = () => number;

/** Win% for the side to move. */
const forMover = (line: EngineLine, mover: 'white' | 'black') =>
  mover === 'white' ? winPct(line.eval) : 100 - winPct(line.eval);

/**
 * Picks a move: a random legal one (by chance `randomMove`), else a weaker candidate within
 * `maxDrop` of the best (by chance `weakerMove`), else the best.
 */
export function chooseMove(
  config: BotConfig,
  fen: string,
  lines: EngineLine[],
  random: Random,
): string | undefined {
  const pos = positionOf(fen);
  if (!pos) return undefined;
  const legal = legalMoves(pos).map(makeUci);
  if (legal.length === 0) return undefined;
  const best = lines[0]?.uciMoves[0];
  if (!best || random() < config.randomMove) return legal[Math.floor(random() * legal.length)];
  if (random() < config.weakerMove) {
    const mover = turnOf(fen);
    const top = forMover(lines[0]!, mover);
    const weaker = lines
      .slice(1)
      .filter((l) => l.uciMoves[0] && top - forMover(l, mover) <= config.maxDrop);
    if (weaker.length > 0) return weaker[Math.floor(random() * weaker.length)]!.uciMoves[0];
  }
  return best;
}

/** The bot's move in `fen` at `level`, from the engine (in front of the background queue). */
export async function botMove(
  fen: string,
  level: BotLevel,
  engine: Pick<EngineService, 'analyse'>,
  random: Random = Math.random,
  signal?: AbortSignal,
): Promise<string | undefined> {
  const config = BOT_LEVELS[level];
  const r = await engine.analyse(fen, {
    nodes: config.nodes,
    multiPv: config.multiPv,
    priority: 'foreground',
    signal,
  });
  return chooseMove(config, fen, r.lines, random);
}
