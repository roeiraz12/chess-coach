import { useState } from 'react';
import { t } from '../../i18n/t';
import { engineService } from '../../services/engine/engineService';
import { playMatch, seeded } from '../../services/bot/match';
import type { BotLevel } from '../../services/bot/levels';
import controls from '../../components/controls.module.css';
import styles from '../../pages/Page.module.css';

/** The levels checked, the opponent they play, and how long. */
const TESTED: BotLevel[] = [1, 8];
const OPPONENT: BotLevel = 6;
const GAMES = 2;
const PLIES = 40;

/**
 * Bot levels against the same opponent with the real engine (A5 acceptance, ADR-0016):
 * a level's material at the end of its games, from its own side, on average.
 * The e2e test reads the numbers from `data-material`.
 */
export default function BotMatchLab() {
  const [results, setResults] = useState<Partial<Record<BotLevel, number>>>({});
  const [running, setRunning] = useState(false);

  async function run() {
    setRunning(true);
    const engine = engineService();
    const out: Partial<Record<BotLevel, number>> = {};
    for (const level of TESTED) {
      let sum = 0;
      for (let g = 0; g < GAMES; g++) {
        const white = g % 2 === 0;
        const r = await playMatch({
          white: white ? level : OPPONENT,
          black: white ? OPPONENT : level,
          plies: PLIES,
          engine,
          random: seeded(1000 * level + g),
        });
        sum += white ? r.whiteBalance : -r.whiteBalance;
      }
      out[level] = sum / GAMES;
      setResults({ ...out });
    }
    setRunning(false);
  }

  return (
    <section>
      <h1 className={styles.title}>{t('lab.bots')}</h1>
      <p className={styles.muted}>
        {t('lab.botsHint', { opponent: OPPONENT, games: GAMES, plies: PLIES })}
      </p>
      <button
        type="button"
        className={controls.primary}
        disabled={running}
        onClick={() => void run()}
      >
        {running ? t('lab.botsRunning') : t('lab.botsRun')}
      </button>
      <ul className={styles.list}>
        {TESTED.map((level) => (
          <li key={level} data-level={level} data-material={results[level] ?? ''}>
            {t('play.levelN', { n: level })}:{' '}
            <bdi dir="ltr">{results[level]?.toFixed(1) ?? '—'}</bdi>
          </li>
        ))}
      </ul>
    </section>
  );
}
