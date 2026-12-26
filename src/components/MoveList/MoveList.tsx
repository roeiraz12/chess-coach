import { Fragment, useEffect, useRef, type ReactNode } from 'react';
import { displaySan, nagText, shownNumber } from '../../services/pgn/notation';
import type { GameTree, TreeNode } from '../../services/pgn/tree';
import type { Color, MoveNotation } from '../../model/types';
import { GradeBadge } from '../GradeBadge/GradeBadge';
import type { BadgeKind } from '../GradeBadge/badges';
import { t } from '../../i18n/t';
import styles from './MoveList.module.css';

const LRI = '⁦';
const PDI = '⁩';

interface Props {
  tree: GameTree;
  /** The user's own variation, shown on its own after the game. */
  free: { fromId: string; nodes: TreeNode[]; engine?: boolean } | null;
  cursor: string;
  notation: MoveNotation;
  onSelect: (id: string) => void;
  /** The grade badge of a main-line move, once it is analysed (A3). */
  badgeOf?: (nodeId: string) => BadgeKind | undefined;
  /** The user's side: the columns' heads say "me" and "opponent" (owner's ask). */
  userColor?: Color | null;
}

/**
 * The moves of the game with the PGN's variations and comments (spec 6.1).
 * The main line is a table, one row per move, read right to left: number · White · Black
 * (owner's choice). Variations and comments sit between rows, as a flowing line.
 * Every move is a button: tap to jump there. Moves are LTR inside the RTL page (lesson 3).
 */
export function MoveList({ tree, free, cursor, notation, onSelect, badgeOf, userColor }: Props) {
  const box = useRef<HTMLDivElement>(null);

  // Keep the current move in sight inside the list only: scrollIntoView would also scroll the
  // page down to the list at every "next".
  useEffect(() => {
    const list = box.current;
    const el = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!list || !el) return;
    if (el.offsetTop < list.scrollTop) list.scrollTop = el.offsetTop;
    else if (el.offsetTop + el.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = el.offsetTop + el.offsetHeight - list.clientHeight;
  }, [cursor]);

  const badge = (id: string) => {
    const kind = badgeOf?.(id);
    return kind && <GradeBadge kind={kind} />;
  };

  const move = (n: TreeNode, withNumber: boolean) => (
    <button
      key={n.id}
      type="button"
      className={styles.move}
      aria-current={n.id === cursor}
      onClick={() => onSelect(n.id)}
    >
      {LRI}
      {/* White moves always show "12."; a black move shows its number only after a break. */}
      {withNumber || !n.moveNumber.endsWith('...') ? `${shownNumber(n.moveNumber)} ` : ''}
      {displaySan(n.san, notation)}
      {nagText(n.nags)}
      {PDI}
      {badge(n.id)}
    </button>
  );

  /** One line from `firstId` down its children[0], with variations after the move they replace. */
  const line = (firstId: string | undefined, depth: number): ReactNode[] => {
    const out: ReactNode[] = [];
    let needNumber = true;
    for (let id = firstId; id;) {
      const n: TreeNode = tree.nodes[id]!;
      out.push(move(n, needNumber));
      needNumber = false;
      if (n.comment) {
        out.push(
          <span key={`${id}-c`} className={styles.comment}>
            {n.comment}
          </span>,
        );
        needNumber = true;
      }
      const parent = n.parentId ? tree.nodes[n.parentId] : undefined;
      if (parent && parent.children[0] === id && parent.children.length > 1) {
        for (const alt of parent.children.slice(1)) {
          out.push(
            <span key={`${alt}-v`} className={styles.variation} data-depth={Math.min(depth + 1, 3)}>
              {line(alt, depth + 1)}
            </span>,
          );
        }
        needNumber = true;
      }
      id = n.children[0];
    }
    return out;
  };

  const cell = (n: TreeNode | null, key: string) =>
    n ? (
      <button
        key={key}
        type="button"
        className={styles.cell}
        aria-current={n.id === cursor}
        onClick={() => onSelect(n.id)}
      >
        {LRI}
        {displaySan(n.san, notation)}
        {nagText(n.nags)}
        {PDI}
        {badge(n.id)}
      </button>
    ) : (
      <span key={key} className={styles.gap} aria-hidden="true">
        …
      </span>
    );

  /** The main line as rows; a comment or a variation closes the row and sits under it. */
  const mainTable = (): ReactNode[] => {
    const out: ReactNode[] = [];
    let open: { num: string; white: TreeNode | null } | null = null;
    const closeRow = (black: TreeNode | null) => {
      if (!open && !black) return;
      const row = open ?? { num: shownNumber(black!.moveNumber), white: null };
      const key = (row.white ?? black)!.id;
      out.push(
        <Fragment key={`row-${key}`}>
          {/* dir="ltr": in the RTL page "1." would be drawn as ".1". */}
          <span className={styles.number} dir="ltr">
            {row.num}
          </span>
          {cell(row.white, `w-${key}`)}
          {cell(black, `b-${key}`)}
        </Fragment>,
      );
      open = null;
    };

    for (let id = tree.nodes[tree.rootId]!.children[0]; id;) {
      const n: TreeNode = tree.nodes[id]!;
      if (n.moveNumber.endsWith('...')) {
        closeRow(n);
      } else {
        closeRow(null);
        open = { num: n.moveNumber, white: n };
      }
      const parent = tree.nodes[n.parentId!]!;
      const alternatives = parent.children[0] === id ? parent.children.slice(1) : [];
      if (n.comment || alternatives.length > 0) {
        closeRow(null);
        if (n.comment) {
          out.push(
            <span key={`${id}-c`} className={`${styles.comment} ${styles.wide}`}>
              {n.comment}
            </span>,
          );
        }
        for (const alt of alternatives) {
          out.push(
            <span key={`${alt}-v`} className={`${styles.variation} ${styles.wide}`} data-depth={1}>
              {line(alt, 1)}
            </span>,
          );
        }
      }
      id = n.children[0];
    }
    closeRow(null);
    return out;
  };

  const root = tree.nodes[tree.rootId]!;
  const head = (color: Color) =>
    t(userColor ? (color === userColor ? 'moves.me' : 'moves.opponent') : `moves.${color}`);
  return (
    <div ref={box} className={styles.list}>
      <span className={styles.head} aria-hidden="true" />
      <span className={styles.head}>{head('white')}</span>
      <span className={styles.head}>{head('black')}</span>
      {root.comment && <span className={`${styles.comment} ${styles.wide}`}>{root.comment}</span>}
      {mainTable()}
      {free && (
        <div className={`${styles.free} ${styles.wide}`}>
          <span className={styles.freeTitle}>
            {t(free.engine ? 'game.engineLine' : 'game.yourVariation')}
          </span>
          {free.nodes.map((n, i) => move(n, i === 0))}
        </div>
      )}
    </div>
  );
}
