import { useEffect } from 'react';
import { Outlet } from 'react-router';
import { queueRunner } from '../services/analysis/queue';
import { reloadOnReset } from '../services/storage/clearAll';
import { BottomNav } from './BottomNav';
import { QueueBar } from '../components/QueueBar/QueueBar';
import styles from './AppShell.module.css';

/** The frame around every page: page content on top, bottom navigation below. */
export function AppShell() {
  // The analysis queue runs while the app is open (spec 8.6). Not where there is no Worker (tests).
  useEffect(() => {
    if (typeof Worker === 'undefined') return;
    queueRunner().start();
  }, []);
  // "Delete all data" in another window: start again from the empty database.
  useEffect(() => reloadOnReset(), []);

  return (
    <div className={styles.shell}>
      <main className={styles.main}>
        <Outlet />
      </main>
      <QueueBar />
      <BottomNav />
    </div>
  );
}
