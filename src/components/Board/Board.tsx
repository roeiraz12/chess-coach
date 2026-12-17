import { useEffect, useRef } from 'react';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Dests, Key } from '@lichess-org/chessground/types';
import '@lichess-org/chessground/assets/chessground.base.css';
import '@lichess-org/chessground/assets/chessground.brown.css';
import '@lichess-org/chessground/assets/chessground.cburnett.css';
import { badgeSvg, type BadgeKind } from '../GradeBadge/badges';
import styles from './Board.module.css';

export interface BoardProps {
  fen: string;
  orientation: 'white' | 'black';
  turnColor: 'white' | 'black';
  check: boolean;
  dests: Dests;
  /** UCI of the move that led here: two highlighted squares (lesson 12). */
  lastMove?: string;
  /** UCI of the next move: a grey arrow (lesson 12). */
  nextMove?: string;
  /** The next move is the user's mistake, before "what was better?": the arrow is red. */
  nextMoveBad?: boolean;
  /** UCI of the engine's best move here: a blue arrow with ★ (lesson 12). */
  bestMove?: string;
  /** The grade of the move that led here: a badge in the corner of its square (lesson 11). */
  badge?: BadgeKind;
  onMove: (from: string, to: string) => void;
}

/**
 * The chessground board. Always left-to-right, whatever the page direction (spec 5.4).
 * Only the side to move can move; dots show the legal squares (lesson 10).
 */
export function Board(props: BoardProps) {
  const el = useRef<HTMLDivElement>(null);
  const ground = useRef<Api | null>(null);
  const onMove = useRef(props.onMove);
  useEffect(() => {
    onMove.current = props.onMove;
  });

  useEffect(() => {
    if (!el.current) return;
    ground.current = Chessground(el.current, {
      coordinates: true,
      animation: { duration: 150 },
      movable: {
        free: false,
        showDests: true,
        events: { after: (orig, dest) => onMove.current(orig, dest) },
      },
      premovable: { enabled: false },
      draggable: { showGhost: true },
    });
    return () => ground.current?.destroy();
  }, []);

  const {
    fen,
    orientation,
    turnColor,
    check,
    dests,
    lastMove,
    nextMove,
    nextMoveBad,
    bestMove,
    badge,
  } = props;
  useEffect(() => {
    const squares = (uci: string) => [uci.slice(0, 2), uci.slice(2, 4)] as [Key, Key];
    const arrow = (uci: string, brush: string): DrawShape => {
      const [orig, dest] = squares(uci);
      return { orig, dest, brush };
    };
    const shapes: DrawShape[] = [];
    // When the next move is also the best one, a single blue arrow (lesson 12).
    if (nextMove && nextMove !== bestMove) {
      shapes.push(arrow(nextMove, nextMoveBad ? 'red' : 'paleGrey'));
    }
    if (bestMove) shapes.push({ ...arrow(bestMove, 'blue'), label: { text: '★' } });
    if (badge && lastMove) {
      // chessground draws custom SVG in a 100×100 box over the square: the badge goes top-right.
      const html = `<g transform="translate(58 2) scale(0.4)">${badgeSvg(badge)}</g>`;
      shapes.push({ orig: squares(lastMove)[1], customSvg: { html } });
    }
    ground.current?.set({
      fen,
      orientation,
      turnColor,
      check: check ? turnColor : false,
      lastMove: lastMove ? squares(lastMove) : undefined,
      movable: { color: turnColor, dests },
      drawable: { autoShapes: shapes },
    });
  }, [fen, orientation, turnColor, check, dests, lastMove, nextMove, nextMoveBad, bestMove, badge]);

  return (
    <div className={styles.wrap} dir="ltr">
      <div ref={el} className={styles.board} />
    </div>
  );
}
