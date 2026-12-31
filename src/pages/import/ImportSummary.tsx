import { useState } from 'react';
import { Link } from 'react-router';
import { saveProfile } from '../../db/db';
import { ChessToken } from '../../components/ChessToken';
import { QueueStatus } from '../../components/QueueBar/QueueBar';
import {
  fillUserColors,
  type ImportItem,
  type ImportResult,
} from '../../services/import/importGames';
import { t, type StringKey } from '../../i18n/t';
import controls from '../../components/controls.module.css';
import styles from './Import.module.css';

function reasonText(item: ImportItem): string {
  if (item.outcome === 'error') return t(`import.error.${item.reason}` as StringKey);
  return t(`import.skip.${item.reason}` as StringKey);
}

/**
 * What happened to every game (spec 4.5). The four numbers always add up to the total,
 * because each game has exactly one outcome.
 */
export function ImportSummary({ result, onMore }: { result: ImportResult; onMore: () => void }) {
  const { counts } = result.batch;
  const total = counts.imported + counts.duplicates + counts.skipped + counts.errors;
  const excluded = result.items.filter((i) => i.outcome === 'imported' && i.excluded).length;
  // Deleted games get one line together: their number is all there is to say.
  const deleted = result.items.filter((i) => i.reason === 'deleted').length;
  const problems = result.items.filter(
    (i) => i.outcome === 'error' || (i.outcome === 'skipped' && i.reason !== 'deleted'),
  );

  const lines: { key: StringKey; value: number }[] = [
    { key: 'summary.imported', value: counts.imported },
    { key: 'summary.duplicates', value: counts.duplicates },
    { key: 'summary.skipped', value: counts.skipped },
    { key: 'summary.errors', value: counts.errors },
  ];

  return (
    <section aria-labelledby="summary-title">
      <h2 id="summary-title" className={styles.stepTitle}>
        {t('summary.title')} · {t('summary.total', { count: total })}
      </h2>
      <dl className={styles.counts}>
        {lines.map((l) => (
          <div key={l.key} className={styles.count}>
            <dt>{t(l.key)}</dt>
            <dd>{l.value}</dd>
          </div>
        ))}
      </dl>
      {excluded > 0 && <p className={styles.note}>{t('summary.excluded', { count: excluded })}</p>}
      {deleted > 0 && <p className={styles.note}>{t('import.deleted', { count: deleted })}</p>}
      {/* Lesson 20: the analysis runs only while the app is on screen. */}
      {counts.imported > 0 && (
        <div className={styles.analysis}>
          <QueueStatus />
          <p className={styles.note}>{t('summary.analysisNote')}</p>
        </div>
      )}

      {problems.length > 0 && (
        <ul className={styles.problems}>
          {problems.map((item) => (
            <li key={item.index}>
              {t('import.gameN', { n: item.index + 1 })}: {reasonText(item)}
              {item.move && (
                <>
                  {' '}
                  <ChessToken>{item.move}</ChessToken>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {result.suggestedUsername && <SuggestUsername name={result.suggestedUsername} />}

      <div className={controls.row}>
        <Link to="/library" className={controls.primary}>
          {t('summary.toLibrary')}
        </Link>
        <button type="button" className={controls.secondary} onClick={onMore}>
          {t('summary.importMore')}
        </button>
      </div>
    </section>
  );
}

/** One name was in every game and no username is saved: offer it (spec 4.5). */
function SuggestUsername({ name }: { name: string }) {
  const [saved, setSaved] = useState(false);
  if (saved) return <p className={styles.note}>{t('settings.saved')}</p>;
  return (
    <div className={styles.suggest}>
      {/* FSI…PDI: a Latin name inside Hebrew keeps the question mark in place. */}
      <p>{t('summary.suggest', { name: `\u2068${name}\u2069` })}</p>
      <button
        type="button"
        className={controls.secondary}
        onClick={async () => {
          await saveProfile({ chessUsername: name });
          await fillUserColors(name);
          setSaved(true);
        }}
      >
        {t('summary.suggestYes')}
      </button>
    </div>
  );
}
