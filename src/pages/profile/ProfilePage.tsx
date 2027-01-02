import { useState } from 'react';
import { Link } from 'react-router';
import { t } from '../../i18n/t';
import { PROFILE } from '../../services/engine/config';
import type {
  Moment,
  Profile,
  ProfileFilter,
  Recommendation,
  ThemeStat,
} from '../../services/profile/profile';
import { SwipeTabs } from '../../components/SwipeTabs/SwipeTabs';
import {
  missedName,
  sentence,
  themeName,
  usePractice,
  useProfileData,
  useProfileFilter,
} from './useProfileData';
import controls from '../../components/controls.module.css';
import pageStyles from '../Page.module.css';
import styles from './ProfilePage.module.css';

/**
 * The player profile (spec 11, A6). On entry only the coverage line, up to 3 strengths and 3
 * weaknesses in two swipe tabs (lesson 30), and one recommendation; everything else is in the
 * full details. Filters: color and period (lesson 29).
 */
export function ProfilePage() {
  const { filter, set, search } = useProfileFilter();
  const profile = useProfileData(filter);
  const [tab, setTab] = useState(0);
  const practice = usePractice();

  return (
    <section className={styles.page}>
      <h1 className={pageStyles.title}>{t('nav.profile')}</h1>
      <Filters filter={filter} set={set} />
      {profile && (
        <>
          <Coverage profile={profile} />
          {profile.coverage.based > 0 && (
            <>
              <SwipeTabs
                label={t('profile.strengths')}
                index={tab}
                onChange={setTab}
                tabs={[
                  { key: 'strengths', label: t('profile.strengths') },
                  { key: 'weaknesses', label: t('profile.weaknesses') },
                ]}
              >
                <ThemeList
                  themes={tab === 0 ? profile.strengths : profile.weaknesses}
                  weak={tab === 1}
                  onPractice={practice.start}
                />
              </SwipeTabs>
              {profile.recommendation && (
                <RecommendationCard
                  rec={profile.recommendation}
                  search={search}
                  onPractice={practice.start}
                />
              )}
              {practice.none && (
                <p role="alert" className={pageStyles.muted}>
                  {t('profile.practiceNone')}
                </p>
              )}
              <Link to={`/profile/details?${search}`} className={controls.secondary}>
                {t('profile.details')}
              </Link>
            </>
          )}
        </>
      )}
    </section>
  );
}

export function Filters({
  filter,
  set,
}: {
  filter: ProfileFilter;
  set: (change: Partial<ProfileFilter>) => void;
}) {
  return (
    <div className={styles.filters} role="group" aria-label={t('profile.filters')}>
      <div className={styles.segments}>
        {(['all', 'white', 'black'] as const).map((c) => (
          <button
            key={c}
            type="button"
            aria-pressed={filter.color === c}
            onClick={() => set({ color: c })}
          >
            {t(`profile.color.${c}`)}
          </button>
        ))}
      </div>
      <div className={styles.segments}>
        {(['all', 30, 100] as const).map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={filter.period === p}
            onClick={() => set({ period: p })}
          >
            {t(`profile.period.${p}`)}
          </button>
        ))}
      </div>
    </div>
  );
}

function Coverage({ profile }: { profile: Profile }) {
  const { based, of, pending, unknownColor, excluded } = profile.coverage;
  if (of === 0 && unknownColor === 0 && excluded === 0)
    return <p className={styles.card}>{t('profile.noGames')}</p>;
  const out = [
    unknownColor > 0 && t('profile.unknownColor', { n: unknownColor }),
    excluded > 0 && t('profile.excluded', { n: excluded }),
  ].filter(Boolean);
  return (
    <div className={styles.card}>
      <p className={styles.line}>
        {pending > 0
          ? t('profile.coverage', { x: based, y: of, z: pending })
          : t('profile.coverageAll', { x: based })}
      </p>
      {out.length > 0 && (
        <p className={styles.small}>
          {t('profile.notIncluded')} {out.join(' · ')}{' '}
          <Link to="/library" className={styles.link}>
            {t('profile.toLibrary')}
          </Link>
        </p>
      )}
      {profile.smallSample && (
        <p className={styles.warning}>{t('profile.smallSample', { n: PROFILE.minGames })}</p>
      )}
    </div>
  );
}

function ThemeList({
  themes,
  weak,
  onPractice,
}: {
  themes: ThemeStat[];
  weak: boolean;
  onPractice: (moments: Moment[]) => void;
}) {
  if (themes.length === 0) return <p className={styles.card}>{t('profile.noData')}</p>;
  return (
    <ul className={styles.themes}>
      {themes.map((theme) => (
        <li key={theme.key} className={styles.theme}>
          <div className={styles.themeText}>
            <strong>{t(themeName(theme))}</strong>
            <span>
              {sentence(theme, weak)} · <TrendLine trend={theme.trend} />
            </span>
          </div>
          {weak && (
            <button
              type="button"
              className={`${controls.secondary} ${styles.practice}`}
              onClick={() => onPractice(theme.missed)}
            >
              {t('profile.practice')}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

export function TrendLine({ trend }: { trend: ThemeStat['trend'] }) {
  return <span className={styles[`trend-${trend}`]}>{t(`profile.trend.${trend}`)}</span>;
}

function RecommendationCard({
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
