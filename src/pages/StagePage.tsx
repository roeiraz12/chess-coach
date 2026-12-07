import { t, type StringKey } from '../i18n/t';
import styles from './Page.module.css';

/**
 * A page whose content is built in a later stage. It says so honestly
 * instead of pretending to work (Definition of Done, item 6).
 */
export function StagePage({ title, stage }: { title: StringKey; stage: string }) {
  return (
    <section>
      <h1 className={styles.title}>{t(title)}</h1>
      <p className={styles.muted}>{t('page.comingIn', { stage })}</p>
    </section>
  );
}
