import { Link } from 'react-router';
import { t } from '../i18n/t';
import styles from './Page.module.css';

/** "More": settings, moving to another device, about and licenses, and the A0 lab. Training and openings come in later stages. */
export function MorePage() {
  return (
    <section>
      <h1 className={styles.title}>{t('nav.more')}</h1>
      <p className={styles.muted}>{t('page.comingIn', { stage: 'A4' })}</p>
      <ul className={styles.list}>
        <li>
          <Link to="/more/settings" className={styles.linkCard}>
            {t('more.settings')}
            <small>{t('more.settingsHint')}</small>
          </Link>
        </li>
        <li>
          <Link to="/more/transfer" className={styles.linkCard}>
            {t('more.transfer')}
            <small>{t('more.transferHint')}</small>
          </Link>
        </li>
        <li>
          <Link to="/more/about" className={styles.linkCard}>
            {t('more.about')}
            <small>{t('more.aboutHint')}</small>
          </Link>
        </li>
        <li>
          <Link to="/lab" className={styles.linkCard}>
            {t('more.lab')}
            <small>{t('more.labHint')}</small>
          </Link>
        </li>
      </ul>
    </section>
  );
}
