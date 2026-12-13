import { Link, Navigate } from 'react-router';
import { lastGameId } from '../services/game/lastGame';
import { t } from '../i18n/t';
import controls from '../components/controls.module.css';
import styles from './Page.module.css';

/** The "Analysis" tab: the last game opened on this device, or how to open one. */
export function AnalysisPage() {
  const id = lastGameId();
  if (id) return <Navigate to={`/game/${id}`} replace />;
  return (
    <section>
      <h1 className={styles.title}>{t('nav.analysis')}</h1>
      <p className={styles.muted}>{t('analysis.empty')}</p>
      <p className={styles.muted}>{t('analysis.emptyHint')}</p>
      <p>
        <Link to="/library" className={controls.primary}>
          {t('game.toLibrary')}
        </Link>
      </p>
    </section>
  );
}
