import { Link } from 'react-router';
import { t } from '../i18n/t';
import styles from './Page.module.css';

/** "More": training, openings and settings come in later stages. For now, only the A0 lab. */
export function MorePage() {
  return (
    <section>
      <h1 className={styles.title}>{t('nav.more')}</h1>
      <p className={styles.muted}>{t('page.comingIn', { stage: 'A4' })}</p>
      <ul className={styles.list}>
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
