/**
 * The explanation of a move (spec 6.3, 6.4 layer 2): Hebrew sentences from templates, built on
 * the facts layer and the saved engine lines. Offline, no AI. One sentence per line, each field
 * under a small heading (lesson 8). Chess tokens are kept apart so the card can isolate them
 * left to right (lesson 3).
 */
import type { Position } from 'chessops/chess';
import { makeFen } from 'chessops/fen';
import { makeSquare, makeUci, parseUci } from 'chessops/util';
import type { NormalMove, Square } from 'chessops/types';
import type { MoveAnalysis, MoveNotation, PositionEval } from '../../model/types';
import { t, type StringKey } from '../../i18n/t';
import { term } from '../../i18n/glossary';
import { forMover } from '../analysis/grade';
import { positionOf, playLine } from '../game/position';
import { displaySan, moveLabel } from '../pgn/notation';
import type { TreeNode } from '../pgn/tree';
import { balance, codeThreat, passTurn, VALUE } from '../facts/board';
import { materialAlong } from '../facts/opportunities';
import { ideaOf, leftHanging } from '../facts/tactics';
import { engineThreat } from '../facts/threat';
import { evalText } from '../analysis/format';

/** A piece of a sentence: Hebrew text, or a chess token shown left to right. */
export type Part = string | { token: string };
export type Line = Part[];

export type Field =
  'played' | 'best' | 'change' | 'threat' | 'why' | 'idea' | 'principle' | 'question';

export interface ExplanationField {
  field: Field;
  lines: Line[];
}

/** A template with chess tokens in its {placeholders}: "{piece} ב-{square}" → parts. */
export function fill(key: StringKey, params: Record<string, Part | Line>): Line {
  return t(key)
    .split(/(\{\w+\})/)
    .filter((s) => s !== '')
    .flatMap((s): Part[] => {
      const m = /^\{(\w+)\}$/.exec(s);
      const value = m && m[1]! in params ? params[m[1]!]! : s;
      return Array.isArray(value) ? value : [value];
    });
}

export const token = (s: string): Part => ({ token: s });

/** A node of the tree for a position, so playLine can name moves in it. */
const nodeAt = (fen: string, ply: number): TreeNode => ({
  id: 'x',
  parentId: null,
  ply,
  san: '',
  uci: '',
  fen,
  moveNumber: '',
  nags: [],
  children: [],
});

export interface ExplainInput {
  /** The position before the user's move, and the move as played. */
  before: TreeNode;
  played: TreeNode;
  /** The engine's results before and after the move. */
  evalBefore: PositionEval;
  evalAfter: PositionEval;
  move: MoveAnalysis;
  notation: MoveNotation;
  chess960: boolean;
}

/** The explanation card's fields, in order. Fields with nothing to say are left out. */
export function explain(i: ExplainInput): ExplanationField[] {
  const pos = positionOf(i.before.fen);
  const next = positionOf(i.played.fen);
  if (!pos || !next) return [];
  const user = pos.turn;
  const fields: ExplanationField[] = [];
  const san = (n: TreeNode) => displaySan(n.san, i.notation);

  fields.push({
    field: 'played',
    lines: [[token(`${san(i.played)} (${evalText(i.evalAfter.eval)})`)]],
  });

  const [best] = i.evalBefore.bestUci
    ? playLine(i.before, [i.evalBefore.bestUci], i.chess960, 'explain')
    : [];
  if (best && best.uci !== i.played.uci) {
    fields.push({
      field: 'best',
      lines: [[token(`${san(best)} (${evalText(i.evalBefore.eval)})`)]],
    });
  }

  const before = Math.round(forMover(i.evalBefore.winPct, user));
  const after = Math.round(forMover(i.evalAfter.winPct, user));
  if (before - after >= 1) {
    fields.push({
      field: 'change',
      lines: [
        fill('explain.change', {
          n: token(String(before - after)),
          before: token(String(before)),
          after: token(String(after)),
        }),
      ],
    });
  }

  const threat = threatLine(pos, i);
  if (threat) fields.push({ field: 'threat', lines: [threat] });

  fields.push({ field: 'why', lines: whyLines(pos, next, i) });

  const idea = ideaLine(pos, i, best);
  if (idea) fields.push({ field: 'idea', lines: [idea] });

  const { principle, question } = lessonOf(i.move, threat !== undefined, next.isStalemate());
  fields.push({ field: 'principle', lines: [[t(principle)]] });
  fields.push({ field: 'question', lines: [[t(question)]] });
  return fields;
}

/** The opponent's threat: found in code, or by the engine on the null move (A4.1). */
function threatLine(pos: Position, i: ExplainInput): Line | undefined {
  const theirs = passTurn(pos);
  if (!theirs) return undefined;
  const at = nodeAt(makeFen(theirs.toSetup()), i.before.ply);
  const code = codeThreat(pos);
  const uci = code ? makeUci(code.move) : engineThreat(i.evalBefore, pos.turn)?.uci;
  if (!uci) return undefined;
  const [node] = playLine(at, [uci], i.chess960, 'threat');
  if (!node) return undefined;
  const move = token(displaySan(node.san, i.notation));
  if (!code) return fill('explain.threat.engine', { move });
  if (code.kind === 'hanging-capture') {
    const role = pos.board.getRole(code.target)!;
    return fill('explain.threat.hanging-capture', {
      piece: term(role),
      square: token(makeSquare(code.target)),
      move,
    });
  }
  return fill(`explain.threat.${code.kind}`, { move });
}

/** Why the move is bad: mated, stalemate, a piece left hanging and where it is taken, material lost. */
function whyLines(pos: Position, next: Position, i: ExplainInput): Line[] {
  const user = pos.turn;
  const lines: Line[] = [];
  const ucis = i.evalAfter.lineUci;
  const replies = playLine(i.played, ucis.slice(0, 6), i.chess960, 'why');
  const ev = i.evalAfter.eval;
  if (ev.kind === 'mate' && ev.value !== 0 && ev.value > 0 !== (user === 'white')) {
    lines.push([t('explain.why.mated')]);
  } else if (next.isStalemate()) {
    lines.push([t('explain.why.stalemate')]);
  } else {
    // A piece of the user's left hanging by the move: which, why, and where it is taken. The
    // line takes a piece when the first move that touches its square ends there.
    const takenAt = (sq: Square) => {
      const name = makeSquare(sq);
      const touch = replies.find((n) => n.uci.slice(0, 4).includes(name));
      return touch?.uci.slice(2, 4) === name ? touch : undefined;
    };
    const hanging = leftHanging(pos, parseUci(i.played.uci) as NormalMove);
    const left = hanging.find((h) => takenAt(h.square)) ?? hanging[0];
    if (left) {
      lines.push(
        fill(`explain.why.${left.why}`, {
          piece: term(next.board.getRole(left.square)!),
          square: token(makeSquare(left.square)),
          by: term(next.board.getRole(left.from)!),
          from: token(makeSquare(left.from)),
        }),
      );
      const takes = takenAt(left.square);
      if (takes) {
        lines.push(fill('explain.why.taken', { move: token(moveLabel(takes, i.notation)) }));
      }
    }
    const material = materialAlong(next, ucis, user, 4, balance(pos, user));
    if (material.end <= -1) {
      // Name the piece only when the net loss is about its worth: a queen traded on the way
      // and a pawn lost in the end is "a pawn", not "the queen".
      const loss = -material.end;
      const named =
        material.lost &&
        material.lost !== 'pawn' &&
        left === undefined &&
        loss >= VALUE[material.lost] - 1;
      lines.push(
        named
          ? material.sideMoves <= 1
            ? fill('explain.why.lostPiece1', { piece: term(material.lost!) })
            : fill('explain.why.lostPiece', {
                piece: term(material.lost!),
                moves: token(String(material.sideMoves)),
              })
          : loss === 1
            ? [t('explain.why.lost1')]
            : fill('explain.why.lost', { n: token(String(loss)) }),
      );
    } else if (left === undefined) {
      lines.push([t('explain.why.position')]);
    }
  }
  if (replies.length > 0) {
    const text = replies
      .map((n, k) =>
        k === 0 || !n.moveNumber.endsWith('...')
          ? moveLabel(n, i.notation)
          : displaySan(n.san, i.notation),
      )
      .join(' ');
    lines.push(fill('explain.why.line', { line: token(text) }));
  }
  return lines;
}

/** The idea of the better move: a mate, a piece to win, or its tactic. */
function ideaLine(pos: Position, i: ExplainInput, best: TreeNode | undefined): Line | undefined {
  const ev = i.evalBefore.eval;
  const user = pos.turn;
  if (ev.kind === 'mate' && ev.value !== 0 && ev.value > 0 === (user === 'white')) {
    return Math.abs(ev.value) === 1
      ? [t('explain.idea.mate1')]
      : fill('explain.idea.mate', { n: token(String(Math.abs(ev.value))) });
  }
  if (!best) return undefined;
  const move = parseUci(best.uci) as NormalMove;
  const idea = ideaOf(pos, move);
  if (idea === 'capture') {
    return fill('explain.idea.capture', {
      piece: term(pos.board.getRole(move.to)!),
      square: token(makeSquare(move.to)),
    });
  }
  return idea && fill('explain.idea.theme', { theme: term(idea) });
}

/** A principle and a question to think about, from what went wrong. */
function lessonOf(
  move: MoveAnalysis,
  threatened: boolean,
  stalemate: boolean,
): { principle: StringKey; question: StringKey } {
  if (stalemate) {
    return { principle: 'explain.principle.stalemate', question: 'explain.question.stalemate' };
  }
  if (move.tags.includes('hanging-piece')) {
    return { principle: 'explain.principle.hanging', question: 'explain.question.hanging' };
  }
  if (threatened || move.opportunities.some((o) => o.kind === 'defense' && !o.found)) {
    return { principle: 'explain.principle.threat', question: 'explain.question.threat' };
  }
  if (move.opportunities.some((o) => o.kind === 'attack' && !o.found)) {
    return { principle: 'explain.principle.tactics', question: 'explain.question.tactics' };
  }
  const flag = move.openingPrincipleFlags[0];
  if (flag) return { principle: `explain.principle.${flag}`, question: 'explain.question.default' };
  return { principle: 'explain.principle.threat', question: 'explain.question.default' };
}
