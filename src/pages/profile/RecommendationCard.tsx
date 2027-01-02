import { Link } from 'react-router';
import { t } from '../../i18n/t';
import { PROFILE } from '../../services/engine/config';
import type { Moment, Recommendation } from '../../services/profile/profile';
import { missedName } from './useProfileData';
import controls from '../../components/controls.module.css';
import styles from './ProfilePage.module.css';

/** The one recommendation (A6), linked to the data behind it: on the profile and at home. */
export function RecommendationCard({
  rec,
  search,
  onPractice,
}: {
  rec: Recommendation;
  search: string;
  onPractice: (moments: Moment[]) => void;
}) {
  let title: string;
  let why: string;
  let action;
  if (rec.kind === 'practice') {
    const n = Math.min(PROFILE.practiceSize, rec.theme.missed.length);
    title = t('profile.rec.practice', { name: t(missedName(rec.theme)), n });
    why = t('profile.rec.practiceWhy', {
      missed: rec.theme.total - rec.theme.found,
      total: rec.theme.total,
    });
    action = (
      <button
        type="button"
        className={controls.primary}
        onClick={() => onPractice(rec.theme.missed)}
      >
        {t('profile.rec.start')}
      </button>
    );
  } else {
    const page = rec.kind === 'time' ? 'phases' : 'mistakes';
    title = t(`profile.rec.${rec.kind}`);
    why =
      rec.kind === 'time'
        ? t('profile.rec.timeWhy', {
            p: Math.round(rec.pressure.per100 ?? 0),
            c: Math.round(rec.calm.per100 ?? 0),
          })
        : t('profile.rec.repeatedWhy', { n: rec.mistakes.length });
    const params = new URLSearchParams(search);
    params.set('page', page);
    action = (
      <Link to={`/profile/details?${params.toString()}`} className={controls.primary}>
        {t('profile.rec.look')}
      </Link>
    );
  }
  return (
    <section className={styles.rec} aria-label={t('profile.recommendation')}>
      <div className={styles.recText}>
        <h2 className={styles.recTitle}>{title}</h2>
        <p className={styles.small}>{why}</p>
      </div>
      {action}
    </section>
  );
}
