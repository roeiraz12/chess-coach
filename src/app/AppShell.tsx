import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router';
import { queueRunner } from '../services/analysis/queue';
import { regradeOld } from '../services/analysis/regrade';
import { fillStats } from '../services/profile/stats';
import { reloadOnReset } from '../services/storage/clearAll';
import { BottomNav } from './BottomNav';
import { ErrorBoundary } from '../components/ErrorBoundary/ErrorBoundary';
import { QueueBar } from '../components/QueueBar/QueueBar';
import styles from './AppShell.module.css';

/** The frame around every page: page content on top, bottom navigation below. */
export function AppShell() {
  const { pathname } = useLocation();
  // The analysis queue runs while the app is open (spec 8.6). Not where there is no Worker (tests).
  useEffect(() => {
    if (typeof Worker === 'undefined') return;
    queueRunner().start();
    // Analyses from before the current grading rules (or from another device) are graded again.
    // After an error they stay old, and the next start tries again.
    // Then the profile's summaries for analyses that have none (from before A6, or a transfer).
    regradeOld()
      .catch((e: unknown) => console.warn('grading again failed', e))
      .then(() => fillStats())
      .catch((e: unknown) => console.warn('profile summaries failed', e));
  }, []);
  // "Delete all data" in another window: start again from the empty database.
  useEffect(() => reloadOnReset(), []);

  return (
    <div className={styles.shell}>
      <main className={styles.main}>
        <ErrorBoundary path={pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>
      <QueueBar />
      <BottomNav />
    </div>
  );
}
