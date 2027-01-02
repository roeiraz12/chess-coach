import { Chess, normalizeMove, type Position } from 'chessops/chess';
import { chessgroundDests } from 'chessops/compat';
import { makeFen, parseFen } from 'chessops/fen';
import { makeSan } from 'chessops/san';
import type { NormalMove } from 'chessops/types';
import { parseUci } from 'chessops/util';
import { moveNumber, standardUci } from '../pgn/parse';
import type { TreeNode } from '../pgn/tree';

/** The position of a FEN, or null if it is not a legal chess position. */
export function positionOf(fen: string): Position | null {
  const setup = parseFen(fen);
  if (setup.isErr) return null;
  const pos = Chess.fromSetup(setup.unwrap());
  return pos.isOk ? pos.unwrap() : null;
}

/** Legal destinations for chessground: square → squares. */
export function destsOf(fen: string, chess960: boolean) {
  const pos = positionOf(fen);
  return pos ? chessgroundDests(pos, { chess960 }) : new Map();
}

export function isCheck(fen: string): boolean {
  return positionOf(fen)?.isCheck() ?? false;
}

export function turnOf(fen: string): 'white' | 'black' {
  return fen.split(' ')[1] === 'b' ? 'black' : 'white';
}

/**
 * A move the user made on the board (from → to) as a tree node, or null if illegal.
 * Castling may come as king-two-squares (e1g1) or king-onto-rook (e1h1): chessops normalizes it.
 * A pawn reaching the last rank becomes a queen (lesson 10).
 */
export function playUserMove(
  parent: TreeNode,
  from: string,
  to: string,
  chess960: boolean,
  id: string,
): TreeNode | null {
  const pos = positionOf(parent.fen);
  if (!pos) return null;
  // `to` may carry a promotion letter, as the engine writes it ("e8n").
  let move = parseUci(from + to);
  if (move && !pos.isLegal(normalizeMove(pos, move))) move = parseUci(from + to + 'q');
  if (!move || !('from' in move)) return null;
  const normal = normalizeMove(pos, move) as NormalMove;
  if (!pos.isLegal(normal)) return null;

  const before = pos.clone();
  const san = makeSan(pos, normal);
  pos.play(normal);
  return {
    id,
    parentId: parent.id,
    ply: parent.ply + 1,
    san,
    uci: standardUci(before, normal, chess960),
    fen: makeFen(pos.toSetup()),
    moveNumber: moveNumber(before),
    nags: [],
    children: [],
  };
}

/**
 * An engine line (UCI moves) from `parent`, as tree nodes one after another.
 * Stops at the first move that is not legal there (it should not happen with engine output).
 */
export function playLine(
  parent: TreeNode,
  ucis: string[],
  chess960: boolean,
  idPrefix: string,
): TreeNode[] {
  const nodes: TreeNode[] = [];
  let at = parent;
  for (const uci of ucis) {
    const node = playUserMove(
      at,
      uci.slice(0, 2),
      uci.slice(2),
      chess960,
      `${idPrefix}-${at.ply + 1}`,
    );
    if (!node) break;
    nodes.push(node);
    at = node;
  }
  return nodes;
}

/** A move as SAN, from a FEN or a position key (a FEN without the counters); null if illegal. */
export function sanOfUci(fenOrKey: string, uci: string): string | null {
  const pos = positionOf(`${fenOrKey.split(' ').slice(0, 4).join(' ')} 0 1`);
  const move = parseUci(uci);
  if (!pos || !move) return null;
  const normal = normalizeMove(pos, move);
  return pos.isLegal(normal) ? makeSan(pos, normal) : null;
}
