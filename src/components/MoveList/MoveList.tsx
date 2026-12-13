import { useEffect, useRef, type ReactNode } from 'react';
import { displaySan, nagText } from '../../services/pgn/notation';
import type { GameTree, TreeNode } from '../../services/pgn/tree';
import type { MoveNotation } from '../../model/types';
import { t } from '../../i18n/t';
import styles from './MoveList.module.css';

const LRI = '⁦';
const PDI = '⁩';

interface Props {
  tree: GameTree;
  /** The user's own variation, shown on its own after the game. */
  free: { fromId: string; nodes: TreeNode[] } | null;
  cursor: string;
  notation: MoveNotation;
  onSelect: (id: string) => void;
}

/**
 * The moves of the game with the PGN's variations and comments (spec 6.1).
 * Every move is a button: tap to jump there. Moves are LTR inside the RTL page (lesson 3).
 */
export function MoveList({ tree, free, cursor, notation, onSelect }: Props) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    box.current
      ?.querySelector('[aria-current="true"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [cursor]);

  const move = (n: TreeNode, withNumber: boolean) => (
    <button
      key={n.id}
      type="button"
      className={styles.move}
      aria-current={n.id === cursor}
      onClick={() => onSelect(n.id)}
    >
      {LRI}
      {/* White moves always show "12."; a black move shows "12..." only after a break. */}
      {withNumber || !n.moveNumber.endsWith('...') ? `${n.moveNumber} ` : ''}
      {displaySan(n.san, notation)}
      {nagText(n.nags)}
      {PDI}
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

  const root = tree.nodes[tree.rootId]!;
  return (
    <div ref={box} className={styles.list}>
      {root.comment && <span className={styles.comment}>{root.comment}</span>}
      {line(root.children[0], 0)}
      {free && (
        <div className={styles.free}>
          <span className={styles.freeTitle}>{t('game.yourVariation')}</span>
          {free.nodes.map((n, i) => move(n, i === 0))}
        </div>
      )}
    </div>
  );
}
