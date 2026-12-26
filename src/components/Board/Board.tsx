import { useEffect, useRef, useState } from 'react';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Dests, Key } from '@lichess-org/chessground/types';
import '@lichess-org/chessground/assets/chessground.base.css';
import '@lichess-org/chessground/assets/chessground.brown.css';
import '@lichess-org/chessground/assets/chessground.cburnett.css';
import { badgeSvg, type BadgeKind } from '../GradeBadge/badges';
import { t } from '../../i18n/t';
import { KING_LABEL, kingMarkSvg, kingSquares, type KingMarks } from './kingMarks';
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
  /** The grade of the next move: a badge where its arrow ends (owner's ask). */
  nextBadge?: BadgeKind;
  /** The end of a decided game: a mark in the corner of each king's square. */
  kings?: KingMarks;
  /** The exercise's frame (lesson 16): green stays once solved, red flashes on a wrong try. */
  frame?: 'correct' | 'wrong';
  /** Squares to mark with a circle: the hints of "find a better move" (A4.2). */
  marks?: string[];
  /** Squares hint 1 names (e.g. the pinned piece and what is behind it): yellow circles. */
  focus?: string[];
  /** Extra arrows, e.g. piece safety (A5): red for danger, green for a chance. */
  arrows?: { uci: string; brush: 'red' | 'green' }[];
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
  // Counts the user's moves. chessground moves the piece itself; if the page ignores the move
  // (e.g. while a try is checked) the fen prop stays the same, and without this the board would
  // keep the moved piece while the dots came from the real position (the owner's bug).
  const [moves, setMoves] = useState(0);

  useEffect(() => {
    if (!el.current) return;
    ground.current = Chessground(el.current, {
      coordinates: true,
      animation: { duration: 150 },
      movable: {
        free: false,
        showDests: true,
        events: {
          after: (orig, dest) => {
            onMove.current(orig, dest);
            setMoves((n) => n + 1);
          },
        },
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
    nextBadge,
  } = props;
  const marks = props.marks?.join(' ') ?? '';
  const focus = props.focus?.join(' ') ?? '';
  const arrows = props.arrows?.map((a) => `${a.uci}:${a.brush}`).join(' ') ?? '';
  // Primitives, so a new `kings` object with the same marks does not reset the board.
  const whiteKing = props.kings?.white;
  const blackKing = props.kings?.black;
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
    if (nextBadge && nextMove) {
      // Top-right like the other badge; bottom-right if that one is on the same square.
      const to = squares(nextMove)[1];
      const shared = badge && lastMove && squares(lastMove)[1] === to;
      const html = `<g transform="translate(58 ${shared ? 58 : 2}) scale(0.4)">${badgeSvg(nextBadge)}</g>`;
      shapes.push({ orig: to, customSvg: { html } });
    }
    for (const a of arrows.split(' ').filter(Boolean)) {
      const [uci, brush] = a.split(':') as [string, string];
      shapes.push(arrow(uci, brush));
    }
    for (const sq of focus.split(' ').filter(Boolean)) {
      shapes.push({ orig: sq as Key, brush: 'yellow' });
    }
    for (const sq of marks.split(' ').filter(Boolean)) {
      shapes.push({ orig: sq as Key, brush: 'green' });
    }
    if (whiteKing || blackKing) {
      // Top-left, so it never hides the grade badge (top-right) on the same square.
      const at = kingSquares(fen);
      const marks: KingMarks = { white: whiteKing, black: blackKing };
      for (const color of ['white', 'black'] as const) {
        const mark = marks[color];
        const sq = at[color];
        if (!mark || !sq) continue;
        const svg = kingMarkSvg(mark, t(KING_LABEL[mark]));
        const html = `<g transform="translate(2 2) scale(0.4)">${svg}</g>`;
        shapes.push({ orig: sq as Key, customSvg: { html } });
      }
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
  }, [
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
    nextBadge,
    whiteKing,
    blackKing,
    marks,
    focus,
    arrows,
    moves,
  ]);

  return (
    <div className={styles.wrap} dir="ltr" data-frame={props.frame}>
      <div ref={el} className={styles.board} />
    </div>
  );
}
