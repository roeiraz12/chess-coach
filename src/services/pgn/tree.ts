import type { San, Uci } from '../../model/types';

/**
 * A game as a tree of moves, built from the PGN each time the game is opened.
 * The main line is always children[0]; other children are variations.
 * Not stored: the PGN itself is the source (Game.pgnOriginal).
 */
export interface TreeNode {
  id: string;
  parentId: string | null;
  /** Half-move number from the start of the game; 0 for the root. */
  ply: number;
  /** Empty for the root. */
  san: San;
  uci: Uci;
  /** Position after this move (for the root: the starting position). */
  fen: string;
  /** "12." or "12..." — the move number as written before this move. */
  moveNumber: string;
  comment?: string;
  clockMs?: number;
  nags: number[];
  children: string[];
}

export interface GameTree {
  rootId: string;
  nodes: Record<string, TreeNode>;
}

export const ROOT_ID = 'root';

/** The main line from the root: the root itself, then every children[0]. */
export function mainline(tree: GameTree): TreeNode[] {
  const out: TreeNode[] = [];
  let node: TreeNode | undefined = tree.nodes[tree.rootId];
  while (node) {
    out.push(node);
    const next: string | undefined = node.children[0];
    node = next ? tree.nodes[next] : undefined;
  }
  return out;
}

/** The nodes from the root down to `id`, root first. */
export function pathTo(tree: GameTree, id: string): TreeNode[] {
  const out: TreeNode[] = [];
  let node: TreeNode | undefined = tree.nodes[id];
  while (node) {
    out.unshift(node);
    node = node.parentId ? tree.nodes[node.parentId] : undefined;
  }
  return out;
}
