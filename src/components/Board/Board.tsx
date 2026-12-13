import { useEffect, useRef } from 'react';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Dests, Key } from '@lichess-org/chessground/types';
import '@lichess-org/chessground/assets/chessground.base.css';
import '@lichess-org/chessground/assets/chessground.brown.css';
import '@lichess-org/chessground/assets/chessground.cburnett.css';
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

  const { fen, orientation, turnColor, check, dests, lastMove, nextMove } = props;
  useEffect(() => {
    const squares = (uci: string) => [uci.slice(0, 2), uci.slice(2, 4)] as [Key, Key];
    const shapes: DrawShape[] = nextMove
      ? [{ orig: squares(nextMove)[0], dest: squares(nextMove)[1], brush: 'paleGrey' }]
      : [];
    ground.current?.set({
      fen,
      orientation,
      turnColor,
      check: check ? turnColor : false,
      lastMove: lastMove ? squares(lastMove) : undefined,
      movable: { color: turnColor, dests },
      drawable: { autoShapes: shapes },
    });
  }, [fen, orientation, turnColor, check, dests, lastMove, nextMove]);

  return (
    <div className={styles.wrap} dir="ltr">
      <div ref={el} className={styles.board} />
    </div>
  );
}
