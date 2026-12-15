import type { EngineLine, PositionEval } from '../../model/types';

/**
 * The engine's lines for a position: the 3 of pass 2 where there are (critical moves),
 * otherwise the one line of pass 1.
 */
export function linesOf(position: PositionEval | undefined): EngineLine[] {
  if (!position) return [];
  if (position.lines && position.lines.length > 0) return position.lines.slice(0, 3);
  return position.lineUci.length > 0 ? [{ uciMoves: position.lineUci, eval: position.eval }] : [];
}
