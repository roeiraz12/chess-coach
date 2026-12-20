/**
 * Key moments and good moments of a game (spec 6.5, A3.2), from the graded moves.
 * Only the user's own moves (owner's choice): where they lost the most, and where they found
 * something hard.
 */
import type { MoveAnalysis } from '../../model/types';
import { MOMENTS } from '../engine/config';
import { forMover } from './grade';

type Graded = Pick<
  MoveAnalysis,
  'ply' | 'isUserMove' | 'winPctBefore' | 'winPctAfter' | 'classification' | 'isOnlyMove'
>;

const moverOf = (m: Graded) => (m.ply % 2 === 1 ? 'white' : 'black');

/** How the move changed its mover's win%, in points: negative when it cost, positive when it gained. */
export const winChange = (m: Graded, mover: 'white' | 'black') =>
  forMover(m.winPctAfter, mover) - forMover(m.winPctBefore, mover);

/** How much the move cost its mover, in win% points (0 when it cost nothing). */
export const dropOf = (m: Graded, mover: 'white' | 'black') =>
  Math.max(0, forMover(m.winPctBefore, mover) - forMover(m.winPctAfter, mover));

/**
 * The user's moves that cost the most, biggest first: at most MOMENTS.keyMax, each at least
 * MOMENTS.keyMinDrop. `startColor` moves at ply 1.
 */
export function keyMoments(moves: Graded[], startColor: 'white' | 'black' = 'white'): number[] {
  const flip = startColor === 'black';
  return moves
    .filter((m) => m.isUserMove)
    .map((m) => {
      const mover = (moverOf(m) === 'white') !== flip ? 'white' : 'black';
      return { ply: m.ply, drop: dropOf(m, mover) };
    })
    .filter((m) => m.drop >= MOMENTS.keyMinDrop)
    .sort((a, b) => b.drop - a.drop || a.ply - b.ply)
    .slice(0, MOMENTS.keyMax)
    .map((m) => m.ply);
}

/**
 * The user's good moves: an only move, or a best / excellent move found when their win% was
 * below MOMENTS.difficultWinPct. At most MOMENTS.goodMax (owner's choice: 5, like the key
 * moments): the ones whose win% changed best for them. Returned in game order.
 */
export function goodMoments(moves: Graded[], startColor: 'white' | 'black' = 'white'): number[] {
  const flip = startColor === 'black';
  const moverFor = (m: Graded) => ((moverOf(m) === 'white') !== flip ? 'white' : 'black');
  return moves
    .filter((m) => {
      if (!m.isUserMove) return false;
      if (m.isOnlyMove && m.classification === 'best') return true;
      const good = m.classification === 'best' || m.classification === 'excellent';
      return good && forMover(m.winPctBefore, moverFor(m)) < MOMENTS.difficultWinPct;
    })
    .map((m) => ({ ply: m.ply, change: winChange(m, moverFor(m)) }))
    .sort((a, b) => b.change - a.change || a.ply - b.ply)
    .slice(0, MOMENTS.goodMax)
    .map((m) => m.ply)
    .sort((a, b) => a - b);
}
