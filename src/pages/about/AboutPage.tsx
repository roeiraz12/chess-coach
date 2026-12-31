import { Link } from 'react-router';
import { t } from '../../i18n/t';
import controls from '../../components/controls.module.css';
import pageStyles from '../Page.module.css';
import styles from './AboutPage.module.css';

export const SOURCE_URL = 'https://github.com/roeiraz12/chess-coach';

/**
 * What the app is built from, and under which license (A2.3). The app is GPL-3.0 because
 * Stockfish, chessops and chessground are: the source must be one tap away.
 * Names, licenses and links are not translated: they are what the projects call themselves.
 */
const PARTS: {
  name: string;
  role: 'engine' | 'rules' | 'board' | 'pieces' | 'openings' | 'storage' | 'ui';
  license: string;
  url: string;
}[] = [
  {
    name: 'Stockfish 19',
    role: 'engine',
    license: 'GPL-3.0',
    url: 'https://github.com/official-stockfish/Stockfish',
  },
  {
    name: 'stockfish.js',
    role: 'engine',
    license: 'GPL-3.0',
    url: 'https://github.com/nmrugg/stockfish.js',
  },
  {
    name: 'chessops',
    role: 'rules',
    license: 'GPL-3.0',
    url: 'https://github.com/niklasf/chessops',
  },
  {
    name: 'chessground',
    role: 'board',
    license: 'GPL-3.0',
    url: 'https://github.com/lichess-org/chessground',
  },
  {
    name: 'cburnett',
    role: 'pieces',
    license: 'GPL-2.0+',
    url: 'https://commons.wikimedia.org/wiki/Category:SVG_chess_pieces',
  },
  {
    name: 'chess-openings',
    role: 'openings',
    license: 'CC0',
    url: 'https://github.com/lichess-org/chess-openings',
  },
  {
    name: 'Dexie',
    role: 'storage',
    license: 'Apache-2.0',
    url: 'https://github.com/dexie/Dexie.js',
  },
  { name: 'React, React Router', role: 'ui', license: 'MIT', url: 'https://react.dev' },
];

/** More → About and licenses. */
export function AboutPage() {
  return (
    <section>
      <Link to="/more" className={controls.back}>
        {t('settings.back')}
      </Link>
      <h1 className={pageStyles.title}>{t('about.title')}</h1>
      <p className={styles.lead}>{t('about.lead')}</p>
      <p className={styles.version}>{t('about.version', { version: __APP_VERSION__ })}</p>
      <a className={controls.primary} href={SOURCE_URL} target="_blank" rel="noreferrer">
        {t('about.source')}
      </a>

      <h2 className={styles.heading}>{t('about.parts')}</h2>
      <ul className={styles.parts}>
        {PARTS.map((p) => (
          <li key={p.name}>
            <a className={styles.part} href={p.url} target="_blank" rel="noreferrer">
              <bdi className={styles.name}>{p.name}</bdi>
              <span className={styles.role}>{t(`about.role.${p.role}`)}</span>
              <bdi dir="ltr" className={styles.license}>
                {p.license}
              </bdi>
            </a>
          </li>
        ))}
      </ul>
      <p className={pageStyles.muted}>
        {t('about.engineFiles')}{' '}
        <a
          className={styles.fileLink}
          href="/engine/sf-19.0.1/COPYING.txt"
          target="_blank"
          rel="noreferrer"
        >
          COPYING.txt
        </a>
      </p>
      <p className={pageStyles.muted}>{t('about.notChesscom')}</p>
    </section>
  );
}
