import { useRef, type ReactNode } from 'react';
import styles from './SwipeTabs.module.css';

export interface Tab {
  key: string;
  label: ReactNode;
}

interface Props {
  tabs: Tab[];
  index: number;
  onChange: (index: number) => void;
  /** The current tab's content. */
  children: ReactNode;
  label: string;
}

/** A sideways move this long, and longer than it is high, is a swipe. */
const SWIPE_PX = 50;

/**
 * Tabs whose content also changes with a sideways swipe (lesson 30). In this right-to-left app
 * the next tab is on the left, and a finger moving right brings it. Written with pointer events:
 * no library. Vertical scrolling still works (touch-action: pan-y).
 */
export function SwipeTabs({ tabs, index, onChange, children, label }: Props) {
  const start = useRef<{ x: number; y: number } | null>(null);
  // A swipe that ends on a row must not also tap it.
  const swiped = useRef(false);
  const go = (i: number) => {
    if (i >= 0 && i < tabs.length && i !== index) onChange(i);
  };
  return (
    <div className={styles.wrap}>
      <div role="tablist" aria-label={label} className={styles.tabs}>
        {tabs.map((tab, i) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            id={`tab-${tab.key}`}
            aria-selected={i === index}
            aria-controls={`panel-${tab.key}`}
            className={styles.tab}
            onClick={() => go(i)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`panel-${tabs[index]!.key}`}
        aria-labelledby={`tab-${tabs[index]!.key}`}
        className={styles.panel}
        onPointerDown={(e) => {
          start.current = { x: e.clientX, y: e.clientY };
          swiped.current = false;
        }}
        onClickCapture={(e) => {
          if (!swiped.current) return;
          swiped.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
        onPointerCancel={() => {
          start.current = null;
        }}
        onPointerUp={(e) => {
          const from = start.current;
          start.current = null;
          if (!from) return;
          const dx = e.clientX - from.x;
          const dy = e.clientY - from.y;
          if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) <= Math.abs(dy)) return;
          swiped.current = true;
          go(dx > 0 ? index + 1 : index - 1);
        }}
      >
        {children}
      </div>
    </div>
  );
}
