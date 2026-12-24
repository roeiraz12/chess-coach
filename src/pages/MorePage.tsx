import { Link } from 'react-router';
import { t } from '../i18n/t';
import styles from './Page.module.css';

/** "More": playing the bot, settings, moving to another device, about and licenses, and the A0 lab. Openings come in part B. */
export function MorePage() {
  return (
    <section>
      <h1 className={styles.title}>{t('nav.more')}</h1>
      <ul className={styles.list}>
        <li>
          <Link to="/play" className={styles.linkCard}>
            {t('more.play')}
            <small>{t('more.playHint')}</small>
          </Link>
        </li>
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
      {/* Openings are part B. */}
      <p className={styles.muted}>{t('page.comingIn', { stage: 'B1' })}</p>
    </section>
  );
}
