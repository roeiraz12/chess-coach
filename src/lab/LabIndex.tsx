import { Link } from 'react-router';
import { t } from '../i18n/t';
import styles from '../pages/Page.module.css';

export default function LabIndex() {
  return (
    <section>
      <h1 className={styles.title}>{t('lab.title')}</h1>
      <ul className={styles.list}>
        <li>
          <Link to="/lab/engine" className={styles.linkCard}>
            {t('lab.engine')}
          </Link>
        </li>
        <li>
          <Link to="/lab/board" className={styles.linkCard}>
            {t('lab.board')}
          </Link>
        </li>
        <li>
          <Link to="/lab/bots" className={styles.linkCard}>
            {t('lab.bots')}
          </Link>
        </li>
      </ul>
    </section>
  );
}
