import { useRef } from 'react';
import { t } from '../../i18n/t';
import { GradeBadge } from '../GradeBadge/GradeBadge';
import { GraphEnds } from '../GraphEnds/GraphEnds';
import type { BadgeKind } from '../GradeBadge/badges';
import styles from './EvalGraph.module.css';

/** The graph's own coordinates: one unit per ply across, 0–100 (win%) down. */
const H = 100;

/**
 * The game's evaluation over time (spec 6.1), drawn by hand in SVG. Like the eval bar: the light
 * area is White's win%, growing from the user's side (bottom when the user plays White).
 * Time runs left to right, like the board (SVG coordinates do not follow the page's RTL).
 * Tap or drag on it to jump to a move. The user's key moments (A3.2) are their grade badges,
 * sitting on the graph's top edge (owner's feedback: an icon on the border line).
 */
export function EvalGraph({
  winPcts,
  ply,
  orientation,
  onSelect,
  marks = [],
}: {
  /** White's win% for every main-line ply (index = ply, 0 = the start); undefined = not yet. */
  winPcts: (number | undefined)[];
  /** The ply on the board, if it is on the main line. */
  ply: number | undefined;
  orientation: 'white' | 'black';
  onSelect: (ply: number) => void;
  /** Moves to mark on the top edge: the user's key moments, with their badges. */
  marks?: { ply: number; kind: BadgeKind }[];
}) {
  const svg = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);
  const last = Math.max(1, winPcts.length - 1);

  // A ply not analysed yet keeps the value before it, so the line has no holes.
  const values: number[] = [];
  for (const w of winPcts) values.push(w ?? values.at(-1) ?? 50);
  const y = (white: number) => (orientation === 'white' ? H - white : white);
  const line = values.map((w, i) => `${i},${y(w)}`).join(' ');
  // Close the light area along the user's edge of the graph.
  const edge = orientation === 'white' ? H : 0;
  const area = `0,${edge} ${line} ${last},${edge}`;

  function select(clientX: number) {
    const box = svg.current?.getBoundingClientRect();
    if (!box || box.width === 0) return;
    const fraction = Math.min(1, Math.max(0, (clientX - box.left) / box.width));
    onSelect(Math.round(fraction * last));
  }

  return (
    // The graph runs left to right like the board; the badges are placed on the same axis.
    <div className={styles.wrap} dir="ltr">
      <svg
        ref={svg}
        className={styles.graph}
        viewBox={`0 0 ${last} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={t('analysis.graph')}
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          select(e.clientX);
        }}
        onPointerMove={(e) => {
          if (dragging.current) select(e.clientX);
        }}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
      >
        <polygon className={styles.white} points={area} />
        <line className={styles.middle} x1={0} y1={H / 2} x2={last} y2={H / 2} />
        {ply !== undefined && (
          <line
            className={styles.cursor}
            x1={ply}
            y1={0}
            x2={ply}
            y2={H}
            data-testid="graph-cursor"
          />
        )}
      </svg>
      {marks.map((m) => (
        <span
          key={m.ply}
          className={styles.mark}
          style={{ insetInlineStart: `${(100 * m.ply) / last}%` }}
          data-testid="graph-mark"
          aria-hidden="true"
        >
          <GradeBadge kind={m.kind} />
        </span>
      ))}
      <GraphEnds />
    </div>
  );
}
