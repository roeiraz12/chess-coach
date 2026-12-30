import { createElement } from 'react';
import type { Color } from '../../model/types';
import { CAPTURE_ROLES, materialOf } from '../../services/game/material';
import { t } from '../../i18n/t';
import styles from './Captured.module.css';

/**
 * The pieces `color` has taken, grouped ("pawn ×3"), and "+N" when that side is ahead in
 * material (owner's ask). The images are chessground's, so they match the board.
 */
export function Captured({ fen, color }: { fen: string; color: Color }) {
  const material = materialOf(fen);
  if (!material) return null;
  const taken = material.taken[color];
  const victim: Color = color === 'white' ? 'black' : 'white';
  const lead = color === 'white' ? material.diff : -material.diff;
  const roles = CAPTURE_ROLES.filter((role) => taken[role] > 0);
  if (roles.length === 0 && lead <= 0) return null;
  return (
    <span
      className={`${styles.captured} cg-wrap`}
      dir="ltr"
      aria-label={t('captured.label', { lead: lead > 0 ? `+${lead}` : '0' })}
    >
      {roles.map((role) => (
        <span key={role} className={styles.group}>
          {createElement('piece', { className: `${role} ${victim}` })}
          {taken[role] > 1 && <span className={styles.count}>{taken[role]}</span>}
        </span>
      ))}
      {lead > 0 && <span className={styles.lead}>+{lead}</span>}
    </span>
  );
}
