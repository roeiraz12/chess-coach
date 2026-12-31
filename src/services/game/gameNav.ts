import type { GameTree, TreeNode } from '../pgn/tree';
import { playLine, playUserMove } from './position';

/**
 * Where the user is in a game, and their own variation (lesson 10).
 *
 * The free variation is a straight line of moves that starts at a node of the game (`fromId`).
 * It lives only here, in memory: leaving the game throws it away.
 */
export interface NavState {
  tree: GameTree;
  chess960: boolean;
  cursor: string;
  /** `engine`: the line came from the engine's lines, not from the user's moves. */
  free: { fromId: string; nodes: TreeNode[]; engine?: boolean } | null;
}

export type NavAction =
  | { type: 'first' }
  | { type: 'prev' }
  | { type: 'next' }
  | { type: 'last' }
  | { type: 'goto'; id: string }
  | { type: 'move'; from: string; to: string }
  /**
   * An engine line: shown as the free variation, standing on its first move. It starts here,
   * or at `fromId`, a move of the game ("what was better?" plays from before a mistake, A3).
   */
  | { type: 'line'; ucis: string[]; fromId?: string }
  | { type: 'backToMain' };

/** At the start, or at `cursor` when the game (still) has that move. */
export function initialNav(tree: GameTree, chess960: boolean, cursor?: string): NavState {
  const known = cursor !== undefined && tree.nodes[cursor] !== undefined;
  return { tree, chess960, cursor: known ? cursor : tree.rootId, free: null };
}

export function nodeOf(s: NavState, id: string): TreeNode | undefined {
  return s.tree.nodes[id] ?? s.free?.nodes.find((n) => n.id === id);
}

export const currentNode = (s: NavState): TreeNode => nodeOf(s, s.cursor)!;

const freeIndex = (s: NavState) => s.free?.nodes.findIndex((n) => n.id === s.cursor) ?? -1;

/** The move that follows in the line being shown (null at the end). */
export function nextNode(s: NavState): TreeNode | null {
  const i = freeIndex(s);
  if (i >= 0) return s.free!.nodes[i + 1] ?? null;
  const next = currentNode(s).children[0];
  return next ? s.tree.nodes[next]! : null;
}

/** From the root to the cursor, through the free variation when inside it. */
export function pathToCursor(s: NavState): TreeNode[] {
  const i = freeIndex(s);
  const end = i >= 0 ? s.free!.fromId : s.cursor;
  const path: TreeNode[] = [];
  for (let n = s.tree.nodes[end]; n; n = n.parentId ? s.tree.nodes[n.parentId] : undefined) {
    path.unshift(n);
  }
  return i >= 0 ? [...path, ...s.free!.nodes.slice(0, i + 1)] : path;
}

export function navReducer(s: NavState, a: NavAction): NavState {
  switch (a.type) {
    case 'first':
      return { ...s, cursor: s.tree.rootId };
    case 'next': {
      const next = nextNode(s);
      return next ? { ...s, cursor: next.id } : s;
    }
    case 'prev': {
      const i = freeIndex(s);
      if (i > 0) return { ...s, cursor: s.free!.nodes[i - 1]!.id };
      if (i === 0) return { ...s, cursor: s.free!.fromId };
      return { ...s, cursor: currentNode(s).parentId ?? s.cursor };
    }
    case 'last': {
      let state = s;
      for (let next = nextNode(state); next; next = nextNode(state)) {
        state = { ...state, cursor: next.id };
      }
      return state;
    }
    case 'goto':
      return nodeOf(s, a.id) ? { ...s, cursor: a.id } : s;
    case 'backToMain':
      if (!s.free) return s;
      // From inside the variation: to where it started. Already in the game: stay there.
      return { ...s, cursor: freeIndex(s) >= 0 ? s.free.fromId : s.cursor, free: null };
    case 'move':
      return playMove(s, a.from, a.to);
    case 'line':
      if (a.fromId && !s.tree.nodes[a.fromId]) return s;
      return playEngineLine(a.fromId ? { ...s, cursor: a.fromId, free: null } : s, a.ucis);
  }
}

function playEngineLine(s: NavState, ucis: string[]): NavState {
  const here = currentNode(s);
  const nodes = playLine(here, ucis, s.chess960, 'free');
  if (nodes.length === 0) return s;
  const i = freeIndex(s);
  const free =
    i >= 0
      ? { ...s.free!, nodes: [...s.free!.nodes.slice(0, i + 1), ...nodes], engine: true }
      : { fromId: here.id, nodes, engine: true };
  return { ...s, cursor: nodes[0]!.id, free };
}

function playMove(s: NavState, from: string, to: string): NavState {
  const here = currentNode(s);
  const node = playUserMove(here, from, to, s.chess960, `free-${here.ply + 1}`);
  if (!node) return s;

  const i = freeIndex(s);
  if (i >= 0) {
    // Inside the free variation: the same move goes forward, another one replaces the rest.
    const nodes = s.free!.nodes;
    if (nodes[i + 1]?.uci === node.uci) return { ...s, cursor: nodes[i + 1]!.id };
    // A move of the user's own makes the line theirs.
    const mine = { ...s.free!, nodes: [...nodes.slice(0, i + 1), node], engine: false };
    return { ...s, cursor: node.id, free: mine };
  }

  // In the game: a move that is in the PGN (main line or variation) just goes there.
  const existing = here.children.map((id) => s.tree.nodes[id]!).find((c) => c.uci === node.uci);
  if (existing) return { ...s, cursor: existing.id };
  return { ...s, cursor: node.id, free: { fromId: here.id, nodes: [node] } };
}
