import { t } from '../../i18n/t';
import { BADGE_LABEL, badgeSvg, type BadgeKind } from './badges';
import styles from './GradeBadge.module.css';

/** A move's grade as a small round badge with its Hebrew name for screen readers (lesson 11). */
export function GradeBadge({ kind }: { kind: BadgeKind }) {
  return (
    <svg
      className={styles.badge}
      viewBox="0 0 100 100"
      role="img"
      aria-label={t(BADGE_LABEL[kind])}
      data-grade={kind}
      // Our own constant markup (badges.ts), never user input.
      dangerouslySetInnerHTML={{ __html: badgeSvg(kind) }}
    />
  );
}
