import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, liveGames } from '../../db/db';
import { useProfile } from '../../hooks/useProfile';
import { t } from '../../i18n/t';
import { DEFAULT_DAILY_LIMIT, loadSession, todaysQueue } from '../../services/training/daily';
import { isOpenGame, loadBotGame } from '../../services/bot/game';
import { PROFILE } from '../../services/engine/config';
import { outcomeOf, opponentOf } from '../../services/library/library';
import { buildProfile, loadProfileInput, type Profile } from '../../services/profile/profile';
import { ChessToken } from '../../components/ChessToken';
import { RecommendationCard } from '../profile/RecommendationCard';
import { sentence, themeName, usePractice } from '../profile/useProfileData';
import controls from '../../components/controls.module.css';
import pageStyles from '../Page.module.css';
import styles from './HomePage.module.css';

const dateFormat = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'numeric' });

/**
 * Home (spec 5.2): import, today's exercises, the last accuracy and its trend, the top strength
 * and weakness, a recommendation, the bot, and recent games. The analysis status is the bar
 * above the navigation, on every screen.
 */
export function HomePage() {
  const input = useLiveQuery(() => loadProfileInput(), []);
  const profile = useMemo(() => (input ? buildProfile(input) : undefined), [input]);
  const practice = usePractice();
  return (
    <section className={styles.page}>
      <div className={styles.header}>
        <h1 className={pageStyles.title}>{t('nav.home')}</h1>
        <Link to="/import" className={`${controls.secondary} ${styles.import}`}>
          + {t('home.import')}
        </Link>
      </div>
      <DailyCard />
      {profile && <AccuracyCard profile={profile} />}
      {profile && <Highlights profile={profile} />}
      {profile?.recommendation && (
        <RecommendationCard rec={profile.recommendation} search="" onPractice={practice.start} />
      )}
      {practice.none && (
        <p role="alert" className={pageStyles.muted}>
          {t('profile.practiceNone')}
        </p>
      )}
      <PlayCard />
      <RecentGames />
    </section>
  );
}

function DailyCard() {
  const profile = useProfile();
  const limit = profile?.settings.dailyLimit ?? DEFAULT_DAILY_LIMIT;
  const data = useLiveQuery(
    async () => ({
      queue: await todaysQueue(limit),
      hasGames: (await db.games.filter((g) => g.deletedAt === null).first()) !== undefined,
    }),
    [limit],
  );
  if (!data) return null;
  const { queue, hasGames } = data;
  const open = loadSession();
  const count = queue.due.length + queue.fresh.length;

  let body;
  if (open && !open.finishedAt)
    body = (
      <Link to="/train" className={controls.primary}>
        {t('home.continue', { n: open.currentIndex + 1 })}
      </Link>
    );
  else if (count > 0)
    body = (
      <>
        <p className={styles.line}>
          {count === 1 ? t('home.dailyOne') : t('home.dailyLeft', { n: count })}
        </p>
        <Link to="/train" className={controls.primary}>
          {t('home.start')}
        </Link>
      </>
    );
  else if (queue.done > 0 || queue.items > 0)
    body = (
      <p className={styles.line}>{queue.done > 0 ? t('home.dailyDone') : t('home.dailyNone')}</p>
    );
  // No exercise yet: the next step is a game, from outside or from the library.
  else
    body = (
      <>
        <p className={styles.line}>{hasGames ? t('home.dailyEmpty') : t('home.noGames')}</p>
        <Link to={hasGames ? '/library' : '/import'} className={controls.primary}>
          {hasGames ? t('game.toLibrary') : t('home.import')}
        </Link>
      </>
    );

  return (
    <section className={styles.card} aria-label={t('home.daily')}>
      <h2 className={styles.title}>🎯 {t('home.daily')}</h2>
      {body}
    </section>
  );
}

/** Playing the bot (A5): start, or continue the game left open. */
function PlayCard() {
  const game = loadBotGame();
  const open = game && isOpenGame(game);
  return (
    <section className={styles.card} aria-label={t('home.play')}>
      <h2 className={styles.title}>♟ {t('home.play')}</h2>
      <Link to="/play" className={controls.primary}>
        {open ? t('home.playContinue') : t('home.playStart')}
      </Link>
    </section>
  );
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The last game's accuracy, the average of the last 10 and its trend. Says how many games it is
 * based on and how many of them are from the last month (lesson 23: no small-sample warning here).
 */
function AccuracyCard({ profile }: { profile: Profile }) {
  const [now] = useState(() => Date.now());
  const all = profile.accuracy;
  const last = all.at(-1);
  if (!last) return null;
  const average = (xs: typeof all) => xs.reduce((n, x) => n + x.accuracy, 0) / xs.length;
  const recent = all.slice(-10);
  const before = all.slice(-20, -10);
  const change = before.length === 10 ? average(recent) - average(before) : null;
  const trend =
    change === null
      ? null
      : change >= PROFILE.accuracyChange
        ? 'up'
        : change <= -PROFILE.accuracyChange
          ? 'down'
          : 'same';
  const monthAgo = new Date(now - 30 * DAY_MS).toISOString();
  const thisMonth = recent.filter((p) => p.when >= monthAgo).length;
  return (
    <section className={styles.card} aria-label={t('home.accuracy')}>
      <h2 className={styles.title}>{t('home.accuracy')}</h2>
      <div className={styles.accuracyRow}>
        <span className={styles.big}>{Math.round(last.accuracy)}</span>
        <span className={styles.line}>
          {t('home.lastGame', { date: dateFormat.format(new Date(last.when)) })}
          <br />
          {t('home.average', { n: recent.length, avg: Math.round(average(recent)) })}
          {trend && ` · ${t(`home.trend.${trend}`)}`}
        </span>
      </div>
      <p className={styles.caption}>{t('home.basedOn', { n: recent.length, month: thisMonth })}</p>
    </section>
  );
}

/** The top strength and the top weakness (spec 11), with a link to the profile. */
function Highlights({ profile }: { profile: Profile }) {
  const rows = [
    profile.strengths[0] && { theme: profile.strengths[0], weak: false },
    profile.weaknesses[0] && { theme: profile.weaknesses[0], weak: true },
  ].filter((r) => !!r);
  if (rows.length === 0) return null;
  return (
    <section className={styles.card} aria-label={t('home.highlights')}>
      <h2 className={styles.title}>{t('home.highlights')}</h2>
      {rows.map(({ theme, weak }) => (
        <Link key={theme.key} to="/profile" className={styles.highlight}>
          <span className={weak ? styles.weak : styles.strong}>
            {t(weak ? 'profile.mark.weakness' : 'profile.mark.strength')}
          </span>
          <span className={styles.highlightText}>
            <strong>{t(themeName(theme))}</strong> · {sentence(theme, weak)}
          </span>
        </Link>
      ))}
    </section>
  );
}

/** The three latest games, with a link to all of them. */
function RecentGames() {
  const games = useLiveQuery(
    async () =>
      (await liveGames())
        .sort((a, b) => (b.date ?? b.createdAt).localeCompare(a.date ?? a.createdAt))
        .slice(0, 3),
    [],
  );
  if (!games || games.length === 0) return null;
  return (
    <section className={styles.recent} aria-label={t('home.recent')}>
      <div className={styles.recentHead}>
        <h2 className={styles.title}>{t('home.recent')}</h2>
        <Link to="/library" className={styles.more}>
          {t('home.allGames')}
        </Link>
      </div>
      <ul className={styles.games}>
        {games.map((g) => {
          const outcome = outcomeOf(g);
          const accuracy = g.userColor ? g.accuracy?.[g.userColor] : undefined;
          return (
            <li key={g.id}>
              <Link to={`/game/${g.id}`} className={styles.game}>
                <span className={styles.gameMain}>
                  <strong>{outcome ? t(`profile.outcome.${outcome}`) : g.result}</strong>{' '}
                  <bdi>{opponentOf(g) ?? `${g.white} – ${g.black}`}</bdi>
                </span>
                <span className={styles.gameMeta}>
                  {g.date && dateFormat.format(new Date(g.date))}
                  {accuracy !== undefined && (
                    <>
                      {' · '}
                      {t('home.gameAccuracy')}{' '}
                      <ChessToken>{String(Math.round(accuracy))}</ChessToken>
                    </>
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
