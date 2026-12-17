import { t, type StringKey } from '../../i18n/t';
import styles from './NavRow.module.css';

export type NavCommand = 'first' | 'prev' | 'next' | 'last' | 'flip';

const BUTTONS: { cmd: NavCommand; icon: string; label: StringKey }[] = [
  { cmd: 'first', icon: '⏭', label: 'nav.first' },
  { cmd: 'prev', icon: '▶', label: 'nav.prev' },
  { cmd: 'next', icon: '◀', label: 'nav.next' },
  { cmd: 'last', icon: '⏮', label: 'nav.last' },
  { cmd: 'flip', icon: '⇅', label: 'nav.flip' },
];

/**
 * One row of buttons under the board, an icon over a word (lesson 15).
 * Right to left, like the page (owner's feedback, A3.1): "start" at the right edge, "flip" at
 * the left. The arrows point the way the row goes: "next" is to the left, so ◀.
 */
export function NavRow({
  onCommand,
  disabled,
}: {
  onCommand: (cmd: NavCommand) => void;
  disabled: Partial<Record<NavCommand, boolean>>;
}) {
  return (
    <div className={styles.row}>
      {BUTTONS.map((b) => (
        <button
          key={b.cmd}
          type="button"
          className={styles.button}
          disabled={disabled[b.cmd]}
          onClick={() => onCommand(b.cmd)}
        >
          <span className={styles.icon} aria-hidden="true">
            {b.icon}
          </span>
          <span className={styles.label}>{t(b.label)}</span>
        </button>
      ))}
    </div>
  );
}
