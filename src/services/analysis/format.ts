import type { Eval } from '../../model/types';

/**
 * An evaluation as text, from White's point of view: "+0.4", "−1.2", "#3", "#−3".
 * A delivered mate (value 0) is just "#". Always shown inside <ChessToken> (lesson 3).
 */
export function evalText(ev: Eval): string {
  if (ev.kind === 'mate') {
    if (ev.value === 0) return '#';
    return ev.value > 0 ? `#${ev.value}` : `#−${-ev.value}`;
  }
  const pawns = (Math.abs(ev.value) / 100).toFixed(1);
  if (pawns === '0.0') return '0.0';
  return ev.value > 0 ? `+${pawns}` : `−${pawns}`;
}
