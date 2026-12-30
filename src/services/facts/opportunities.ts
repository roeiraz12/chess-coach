/**
 * Material along an engine line, and the opportunities of spec 11.2: was there a tactic to
 * play or a threat to stop, and did the user find it. Measured on the engine lines already
 * saved with the analysis; no new search.
 */
import type { Position } from 'chessops/chess';
import { makeUci, opposite, parseUci } from 'chessops/util';
import type { Color, NormalMove, Role } from 'chessops/types';
import type { Eval, Opportunity, TacticalTheme } from '../../model/types';
import { OPPORTUNITY } from '../engine/config';
import { after, balance, codeThreat, exposed, recaptureGain, type CodeThreat } from './board';
import { tagsOfMove } from './tactics';

/** What a line does to `side`'s material: the most it gains, when, and which piece it loses. */
export interface MaterialLine {
  /** `side`'s balance change at its best point within the window (positive = gain). */
  gain: number;
  /** The balance change at the end of the window (negative = loss). */
  end: number;
  /** In how many of `side`'s moves the end change is first reached. */
  sideMoves: number;
  /** The most valuable piece of `side`'s taken along the line, if any. */
  lost?: Role;
  /** `side` is mated on the line. */
  mated: boolean;
}

/**
 * Plays `ucis` from `pos` (stopping at an illegal move) for at most `sideMoves` moves of `side`,
 * and measures `side`'s material against `baseline` at the points where `side` is to move
 * (after the opponent's reply), so a capture half-way through an exchange does not count.
 * A line that ends before the window is measured where it ends. If the last move played was a
 * capture, taking back on that square is counted too: neither end may stop mid-exchange.
 */
export function materialAlong(
  pos: Position,
  ucis: string[],
  side: Color,
  sideMoves: number = OPPORTUNITY.gainMoves,
  baseline: number = balance(pos, side),
): MaterialLine {
  const line: MaterialLine = { gain: 0, end: 0, sideMoves: 0, mated: false };
  let p = pos;
  let moves = 0;
  let lostValue = 0;
  let measuredLast = false;
  /** What the side to move still wins back on the square of the last capture (p's last move). */
  let takeBack = 0;
  const measure = (settle: boolean) => {
    const pending = settle ? (p.turn === side ? takeBack : -takeBack) : 0;
    const change = balance(p, side) - baseline + pending;
    line.gain = Math.max(line.gain, change);
    if (change !== line.end) {
      line.end = change;
      line.sideMoves = moves;
    }
  };
  const lostOrder: Role[] = ['queen', 'rook', 'bishop', 'knight', 'pawn'];
  for (const uci of ucis) {
    const m = parseUci(uci) as NormalMove | undefined;
    if (!m || !p.isLegal(m)) break;
    const taken = p.board.get(m.to);
    if (taken && taken.color === side && taken.role !== 'king') {
      const v = lostOrder.length - lostOrder.indexOf(taken.role);
      if (v > lostValue) {
        lostValue = v;
        line.lost = taken.role;
      }
    }
    if (p.turn === side) moves++;
    const total = balance(p, side);
    p = after(p, m);
    takeBack = balance(p, side) !== total ? recaptureGain(p, m.to) : 0;
    if (p.isCheckmate()) {
      line.mated = p.turn === side;
      break;
    }
    measuredLast = p.turn === side;
    if (measuredLast) {
      const last = moves >= sideMoves;
      measure(last);
      if (last) return line;
    }
  }
  // The line ended before the window: what it got to still counts.
  if (!line.mated && p !== pos && (!measuredLast || takeBack > 0)) measure(true);
  return line;
}

/** A mate for `side` in at most `moves` of its moves, by the engine's eval (White's view). */
const matesIn = (ev: Eval | undefined, side: Color, moves: number) =>
  ev?.kind === 'mate' &&
  ev.value !== 0 &&
  ev.value > 0 === (side === 'white') &&
  Math.abs(ev.value) <= moves;

const TACTICS: TacticalTheme[] = ['fork', 'skewer', 'discovered-attack', 'back-rank-mate'];

export interface OpportunityInput {
  /** Before the user's move, the user to move. */
  before: Position;
  /** The balance before the opponent's last move (the user's side), if there was one. */
  baselineBalance: number;
  /** The engine's best move and line from `before`, and its eval. */
  bestUci: string | null;
  bestLine: string[];
  bestEval: Eval;
  /** The user's move, the engine line after it, and its eval. */
  playedUci: string;
  lineAfter: string[];
  evalAfter: Eval;
}

/** The attacking opportunity in `before`, if the best move is a winning tactic (11.2). */
export function attackChance(
  i: OpportunityInput,
): { theme: TacticalTheme | 'hanging-capture'; gain: number; mate: boolean } | undefined {
  const user = i.before.turn;
  const best = i.bestUci ? (parseUci(i.bestUci) as NormalMove | undefined) : undefined;
  if (!best || !i.before.isLegal(best)) return undefined;
  const mate = matesIn(i.bestEval, user, OPPORTUNITY.mateMoves);
  const line = materialAlong(i.before, i.bestLine, user, OPPORTUNITY.gainMoves, i.baselineBalance);
  if (!mate && line.gain < OPPORTUNITY.minGain) return undefined;
  const tags = tagsOfMove(i.before, best);
  let theme: TacticalTheme | 'hanging-capture' | undefined = TACTICS.find((t) => tags.includes(t));
  if (!theme && mate) theme = 'mate';
  // A pin the move also happens to make does not come before simply taking a free piece.
  const free = i.before.board.get(best.to) ? exposed(i.before, best.to) : undefined;
  if (!theme && free && free.why !== 'outnumbered') theme = 'hanging-capture';
  if (!theme && tags.includes('pin')) theme = 'pin';
  if (!theme && free) theme = 'hanging-capture';
  if (!theme && tags.includes('mate-threat')) theme = 'mate-threat';
  return theme ? { theme, gain: line.gain, mate } : undefined;
}

/** Whether the user's move found the attacking chance: the best move, or one about as good. */
export function attackFound(i: OpportunityInput, chance: { gain: number; mate: boolean }): boolean {
  if (i.playedUci === i.bestUci) return true;
  const user = i.before.turn;
  if (matesIn(i.evalAfter, user, OPPORTUNITY.mateMoves)) return true;
  if (chance.mate) return false;
  const played = parseUci(i.playedUci) as NormalMove;
  const line = materialAlong(
    after(i.before, played),
    i.lineAfter,
    user,
    OPPORTUNITY.gainMoves,
    i.baselineBalance,
  );
  return line.gain >= chance.gain - OPPORTUNITY.foundSlack;
}

/** Whether the user's move stopped the threat: not mated, and at most a pawn lost net. */
export function defenseFound(i: OpportunityInput): boolean {
  const user = i.before.turn;
  if (matesIn(i.evalAfter, opposite(user), 99)) return false;
  const played = parseUci(i.playedUci) as NormalMove;
  const line = materialAlong(
    after(i.before, played),
    i.lineAfter,
    user,
    OPPORTUNITY.gainMoves,
    balance(i.before, user),
  );
  return !line.mated && line.end >= -OPPORTUNITY.defenseSlack;
}

/** A key that says two opportunities are the same one, still on the board (11.2: count once). */
export const sameKey = (kind: 'attack' | 'defense', move: string) => `${kind}:${move}`;

/** The opportunities at one move of the user's, with keys to drop the ones still on the board. */
export function opportunitiesAt(
  i: OpportunityInput,
  previousKeys: ReadonlySet<string>,
): { opportunities: Opportunity[]; keys: Set<string>; threat?: CodeThreat } {
  const opportunities: Opportunity[] = [];
  const keys = new Set<string>();
  const chance = attackChance(i);
  if (chance && i.bestUci) {
    const key = sameKey('attack', i.bestUci);
    keys.add(key);
    if (!previousKeys.has(key)) {
      opportunities.push({ kind: 'attack', theme: chance.theme, found: attackFound(i, chance) });
    }
  }
  const threat = codeThreat(i.before);
  if (threat) {
    const key = sameKey('defense', makeUci(threat.move));
    keys.add(key);
    if (!previousKeys.has(key)) {
      opportunities.push({ kind: 'defense', theme: threat.kind, found: defenseFound(i) });
    }
  }
  return { opportunities, keys, threat };
}
