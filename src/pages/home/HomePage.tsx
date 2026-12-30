import { Link } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { useProfile } from '../../hooks/useProfile';
import { t } from '../../i18n/t';
import { DEFAULT_DAILY_LIMIT, loadSession, todaysQueue } from '../../services/training/daily';
import { isOpenGame, loadBotGame } from '../../services/bot/game';
import controls from '../../components/controls.module.css';
import pageStyles from '../Page.module.css';
import styles from './HomePage.module.css';

/**
 * Home (spec 5.1). For now the "exercises for today" card (A4.3, lesson 24) and playing the
 * bot (A5); the rest of
 * the page comes in A6 and says so.
 */
export function HomePage() {
  return (
    <section>
      <h1 className={pageStyles.title}>{t('nav.home')}</h1>
      <DailyCard />
      <PlayCard />
      <p className={pageStyles.muted}>{t('page.comingIn', { stage: 'A6' })}</p>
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
