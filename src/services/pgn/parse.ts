import {
  emptyHeaders,
  makePgn,
  parseComment,
  parsePgn,
  startingPosition,
  type ChildNode,
  type PgnNodeData,
} from 'chessops/pgn';
import { parseSan } from 'chessops/san';
import { makeFen } from 'chessops/fen';
import { makeSquare, makeUci, squareFile } from 'chessops/util';
import { castlingSide, type Position } from 'chessops/chess';
import type { NormalMove } from 'chessops/types';
import { ROOT_ID, type GameTree, type TreeNode } from './tree';

export type ParseError =
  /** A move that is not legal in its position. `move` is written like "12... Nf3". */
  | { kind: 'illegal-move'; move: string }
  /** The FEN / SetUp headers describe an impossible position. */
  | { kind: 'bad-start-position' }
  /** Neither headers nor moves. */
  | { kind: 'empty' };

export type ParsedGame =
  | {
      ok: true;
      /** 0-based position of the game in the text. */
      index: number;
      headers: Record<string, string>;
      tree: GameTree;
      /** The game as PGN, written back by chessops (headers, clocks and variations kept). */
      pgn: string;
    }
  | { ok: false; index: number; headers: Record<string, string>; error: ParseError };

export const moveNumber = (pos: Position) =>
  `${pos.fullmoves}${pos.turn === 'white' ? '.' : '...'}`;

/**
 * UCI as engines and chessground expect it in a standard game: castling is the king's two-square
 * move (e1g1), not chessops' king-onto-rook form (e1h1), which is kept for Chess960.
 */
export function standardUci(pos: Position, move: NormalMove, chess960: boolean): string {
  const side = castlingSide(pos, move);
  if (!side || chess960) return makeUci(move);
  const rank = move.from - squareFile(move.from);
  const to = rank + (side === 'a' ? 2 : 6);
  return makeSquare(move.from) + makeSquare(to);
}

class IllegalMove extends Error {
  constructor(readonly move: string) {
    super(move);
  }
}

/** Joins a node's comments without the [%clk …] commands; undefined when nothing is left. */
function commentText(comments: string[] | undefined): string | undefined {
  const text = (comments ?? [])
    .map((c) => parseComment(c).text)
    .join(' ')
    .trim();
  return text || undefined;
}

function clockOf(comments: string[] | undefined): number | undefined {
  for (const c of comments ?? []) {
    const clock = parseComment(c).clock;
    if (clock !== undefined) return Math.round(clock * 1000);
  }
  return undefined;
}

/**
 * Splits a PGN text into games and checks every move, including variations. Chess rules and PGN
 * syntax come from chessops; this only shapes the result.
 */
export function parseGames(text: string): ParsedGame[] {
  return parsePgn(text, emptyHeaders).map((game, index): ParsedGame => {
    const headers = Object.fromEntries(game.headers);
    if (game.headers.size === 0 && game.moves.children.length === 0) {
      return { ok: false, index, headers, error: { kind: 'empty' } };
    }
    const start = startingPosition(game.headers);
    if (start.isErr) {
      return { ok: false, index, headers, error: { kind: 'bad-start-position' } };
    }
    const startPos = start.unwrap();
    const chess960 = /960/.test(game.headers.get('Variant') ?? '');
    const nodes: Record<string, TreeNode> = {};
    nodes[ROOT_ID] = {
      id: ROOT_ID,
      parentId: null,
      ply: 0,
      san: '',
      uci: '',
      fen: makeFen(startPos.toSetup()),
      moveNumber: '',
      comment: commentText(game.comments),
      nags: [],
      children: [],
    };
    let counter = 0;

    const addChildren = (
      parent: TreeNode,
      pos: Position,
      children: ChildNode<PgnNodeData>[],
    ): void => {
      for (const child of children) {
        const before = pos.clone();
        const label = `${moveNumber(before)} ${child.data.san}`;
        const move = parseSan(before, child.data.san);
        if (!move || !('from' in move)) throw new IllegalMove(label);
        const after = before.clone();
        after.play(move);
        const node: TreeNode = {
          id: `n${++counter}`,
          parentId: parent.id,
          ply: parent.ply + 1,
          san: child.data.san,
          uci: standardUci(before, move, chess960),
          fen: makeFen(after.toSetup()),
          moveNumber: moveNumber(before),
          comment: commentText(child.data.comments),
          clockMs: clockOf(child.data.comments),
          nags: child.data.nags ?? [],
          children: [],
        };
        nodes[node.id] = node;
        parent.children.push(node.id);
        addChildren(node, after, child.children);
      }
    };

    try {
      addChildren(nodes[ROOT_ID], startPos, game.moves.children);
    } catch (e) {
      if (e instanceof IllegalMove) {
        return { ok: false, index, headers, error: { kind: 'illegal-move', move: e.move } };
      }
      throw e;
    }
    return { ok: true, index, headers, tree: { rootId: ROOT_ID, nodes }, pgn: makePgn(game) };
  });
}
