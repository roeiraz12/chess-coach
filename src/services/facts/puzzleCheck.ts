/**
 * How well the tactical tags recognize Lichess puzzle themes (spec A4 acceptance), on the sample
 * in fixtures/lichess-puzzles.json. A puzzle starts with the opponent's move; the solver's moves
 * follow. A theme counts as found if any of the solver's moves carries our tag.
 */
import { parseUci } from 'chessops/util';
import type { NormalMove } from 'chessops/types';
import type { Position } from 'chessops/chess';
import { positionOf } from '../game/position';
import { after, isHanging, mateInOne } from './board';
import { tagsOfMove } from './tactics';

export interface Puzzle {
  id: string;
  fen: string;
  moves: string;
  themes: string[];
}

type Check = (pos: Position, move: NormalMove, last: boolean) => boolean;

/** The Lichess theme → our test on one of the solver's moves. */
export const THEME_CHECKS: Record<string, Check> = {
  fork: (pos, m) => tagsOfMove(pos, m).includes('fork'),
  pin: (pos, m) => tagsOfMove(pos, m).includes('pin'),
  skewer: (pos, m) => tagsOfMove(pos, m).includes('skewer'),
  discoveredAttack: (pos, m) => tagsOfMove(pos, m).includes('discovered-attack'),
  backRankMate: (pos, m, last) => last && tagsOfMove(pos, m).includes('back-rank-mate'),
  hangingPiece: (pos, m) => {
    const taken = pos.board.get(m.to);
    return !!taken && taken.color !== pos.turn && isHanging(pos, m.to);
  },
  mateIn1: (pos) => mateInOne(pos) !== undefined,
};

/** Whether our check finds the puzzle's theme on one of the solver's moves. */
export function recognizes(puzzle: Puzzle, theme: string): boolean {
  const check = THEME_CHECKS[theme];
  let pos = positionOf(puzzle.fen);
  if (!check || !pos) return false;
  const moves = puzzle.moves.split(' ');
  for (let i = 0; i < moves.length; i++) {
    const m = parseUci(moves[i]!) as NormalMove | undefined;
    if (!m || !pos.isLegal(m)) return false;
    const solver = i % 2 === 1;
    if (solver && check(pos, m, i >= moves.length - 2)) return true;
    pos = after(pos, m);
  }
  return false;
}

/** Recall per theme on a sample: found / puzzles with that theme. */
export function recallByTheme(puzzles: Puzzle[]): Record<string, { found: number; of: number }> {
  const out: Record<string, { found: number; of: number }> = {};
  for (const theme of Object.keys(THEME_CHECKS)) {
    const withTheme = puzzles.filter((p) => p.themes.includes(theme));
    out[theme] = {
      found: withTheme.filter((p) => recognizes(p, theme)).length,
      of: withTheme.length,
    };
  }
  return out;
}
