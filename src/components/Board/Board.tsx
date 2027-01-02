import { createElement, useEffect, useRef, useState } from 'react';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';
import '@lichess-org/chessground/assets/chessground.base.css';
import '@lichess-org/chessground/assets/chessground.brown.css';
import '@lichess-org/chessground/assets/chessground.cburnett.css';
import { badgeSvg, type BadgeKind } from '../GradeBadge/badges';
import { useBackClose } from '../../hooks/useBackClose';
import { t } from '../../i18n/t';
import { KING_LABEL, kingMarkSvg, kingSquares, type KingMarks } from './kingMarks';
import styles from './Board.module.css';

export interface BoardProps {
  fen: string;
  orientation: 'white' | 'black';
  turnColor: 'white' | 'black';
  check: boolean;
  dests: ReadonlyMap<string, readonly string[]>;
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
  const shownFen = useRef(props.fen);
  useEffect(() => {
    onMove.current = props.onMove;
    shownFen.current = props.fen;
  });
  // Counts the user's moves. chessground moves the piece itself; if the page ignores the move
  // (e.g. while a try is checked) the fen prop stays the same, and without this the board would
  // keep the moved piece while the dots came from the real position (the owner's bug).
  const [moves, setMoves] = useState(0);
  // A pawn on the last rank waits here for the user's choice of piece (owner's ask: no automatic
  // queen). Every board gets it: analysis, training and the bot.
  const [promotion, setPromotion] = useState<{
    from: string;
    to: string;
    color: 'white' | 'black';
    fen: string;
  } | null>(null);
  // The page moved on under the picker ("back", the time ran out): there is nothing to choose.
  if (
    promotion &&
    (promotion.fen !== props.fen || !props.dests.get(promotion.from)?.includes(promotion.to))
  )
    setPromotion(null);
  useBackClose(promotion !== null, () => promote(null));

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
            const piece = ground.current?.state.pieces.get(dest);
            if (piece?.role === 'pawn' && (dest[1] === '1' || dest[1] === '8')) {
              setPromotion({ from: orig, to: dest, color: piece.color, fen: shownFen.current });
              return;
            }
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
    lastMove,
    nextMove,
    nextMoveBad,
    bestMove,
    badge,
    nextBadge,
  } = props;
  // Texts, so a new object with the same content does not set the board again.
  const dests = [...props.dests].map(([from, to]) => `${from}:${to.join(',')}`).join(' ');
  const marks = props.marks?.join(' ') ?? '';
  const focus = props.focus?.join(' ') ?? '';
  const arrows = props.arrows?.map((a) => `${a.uci}:${a.brush}`).join(' ') ?? '';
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
      // Top-right like the other badge. If that one is on the same square (4.14): bottom-right,
      // in a ring of the color whose move it is, so each badge says whose move it grades.
      const to = squares(nextMove)[1];
      const shared = badge && lastMove && squares(lastMove)[1] === to;
      const ring = turnColor === 'white' ? ['#fff', '#222'] : ['#222', '#fff'];
      const frame = shared
        ? `<circle cx="50" cy="50" r="58" fill="${ring[0]}" stroke="${ring[1]}" stroke-width="4"/>`
        : '';
      const html = `<g transform="translate(58 ${shared ? 56 : 2}) scale(0.4)">${frame}${badgeSvg(nextBadge)}</g>`;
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
      movable: {
        color: turnColor,
        dests: new Map(
          dests
            .split(' ')
            .filter(Boolean)
            .map((d) => d.split(':') as [Key, string])
            .map(([from, to]) => [from, to.split(',') as Key[]]),
        ),
      },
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

  function promote(letter: string | null) {
    if (promotion && letter) onMove.current(promotion.from, promotion.to + letter);
    setPromotion(null);
    setMoves((n) => n + 1); // back to the position the page gives, if nothing was chosen
  }

  return (
    <div className={styles.wrap} dir="ltr" data-frame={props.frame}>
      {/* chessground remembers where the board is on the page. If something above it changed
          height since, a tap would pick the wrong square: measure again at every touch. */}
      <div
        ref={el}
        className={styles.board}
        onPointerDownCapture={() => ground.current?.state.dom.bounds.clear()}
      />
      {promotion && <PromotionPicker {...promotion} orientation={orientation} onPick={promote} />}
    </div>
  );
}

const PROMOTION = [
  { letter: 'q', role: 'queen' },
  { letter: 'n', role: 'knight' },
  { letter: 'r', role: 'rook' },
  { letter: 'b', role: 'bishop' },
] as const;

/**
 * Four pieces in the promotion square's column, from the board's edge inwards (like Lichess).
 * A tap outside takes the pawn back.
 */
function PromotionPicker(props: {
  to: string;
  color: 'white' | 'black';
  orientation: 'white' | 'black';
  onPick: (letter: string | null) => void;
}) {
  const file = props.to.charCodeAt(0) - 97;
  const column = props.orientation === 'white' ? file : 7 - file;
  const atTop = (props.to[1] === '8') === (props.orientation === 'white');
  return (
    <div
      className={`${styles.promotion} cg-wrap`}
      role="dialog"
      aria-label={t('board.promotion')}
      onClick={() => props.onPick(null)}
    >
      {PROMOTION.map((p, i) => (
        <button
          key={p.letter}
          type="button"
          className={styles.choice}
          style={{
            insetInlineStart: `${column * 12.5}%`,
            [atTop ? 'insetBlockStart' : 'insetBlockEnd']: `${i * 12.5}%`,
          }}
          aria-label={t(`board.piece.${p.role}`)}
          onClick={(e) => {
            e.stopPropagation();
            props.onPick(p.letter);
          }}
        >
          {/* chessground's piece images are drawn for <piece class="role color"> in .cg-wrap. */}
          {createElement('piece', { className: `${p.role} ${props.color}` })}
        </button>
      ))}
    </div>
  );
}
