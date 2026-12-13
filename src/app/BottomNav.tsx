import { NavLink, useLocation } from 'react-router';
import { t, type StringKey } from '../i18n/t';
import { NavIcon, type NavIconName } from './NavIcon';
import styles from './BottomNav.module.css';

interface NavItem {
  to: string;
  label: StringKey;
  icon: NavIconName;
}

// Order is in reading order (RTL): "home" is the rightmost item.
const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'nav.home', icon: 'home' },
  { to: '/library', label: 'nav.library', icon: 'library' },
  { to: '/analysis', label: 'nav.analysis', icon: 'analysis' },
  { to: '/profile', label: 'nav.profile', icon: 'profile' },
  { to: '/more', label: 'nav.more', icon: 'more' },
];

export function BottomNav() {
  // A game screen belongs to the "Analysis" tab.
  const onGame = useLocation().pathname.startsWith('/game/');
  return (
    <nav className={styles.nav} aria-label={t('nav.label')}>
      {NAV_ITEMS.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.to === '/'}
          className={({ isActive }) =>
            isActive || (onGame && item.to === '/analysis')
              ? `${styles.item} ${styles.active}`
              : styles.item
          }
        >
          <NavIcon name={item.icon} />
          <span className={styles.label}>{t(item.label)}</span>
        </NavLink>
      ))}
    </nav>
  );
}
