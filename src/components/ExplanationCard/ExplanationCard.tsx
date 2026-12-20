import type { ExplanationField } from '../../services/explain/explain';
import { t } from '../../i18n/t';
import { ChessToken } from '../ChessToken';
import styles from './ExplanationCard.module.css';

/**
 * The explanation of a move (spec 6.3): each field under a small heading, one sentence a line
 * (lesson 8), chess tokens left to right inside the Hebrew (lesson 3).
 */
export function ExplanationCard({ fields }: { fields: ExplanationField[] }) {
  return (
    <section className={styles.card} aria-label={t('explain.title')}>
      {fields.map((f) => (
        <div key={f.field} className={styles.field}>
          <h4 className={styles.heading}>{t(`explain.field.${f.field}`)}</h4>
          {f.lines.map((line, i) => (
            <p key={i} className={styles.line}>
              {line.map((part, j) =>
                typeof part === 'string' ? (
                  <span key={j}>{part}</span>
                ) : (
                  <ChessToken key={j}>{part.token}</ChessToken>
                ),
              )}
            </p>
          ))}
        </div>
      ))}
    </section>
  );
}
