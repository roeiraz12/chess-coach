import { Outlet } from 'react-router';
import { BottomNav } from './BottomNav';
import styles from './AppShell.module.css';

/** The frame around every page: page content on top, bottom navigation below. */
export function AppShell() {
  return (
    <div className={styles.shell}>
      <main className={styles.main}>
        <Outlet />
      </main>
      <BottomNav />
    </div>
  );
}
