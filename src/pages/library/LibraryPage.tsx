import { useState } from 'react';
import { Link } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, liveGames } from '../../db/db';
import { analysedGameIds } from '../../services/analysis/queue';
import { ChessToken } from '../../components/ChessToken';
import { exportPgn } from '../../services/library/exportPgn';
import {
  activeFilterCount,
  filterGames,
  NO_LIBRARY_FILTERS,
  opponentOf,
  rememberFilters,
  rememberedFilters,
  outcomeOf,
  type LibraryFilters,
} from '../../services/library/library';
import { t, type StringKey } from '../../i18n/t';
import type { Game, Speed } from '../../model/types';
import controls from '../../components/controls.module.css';
import pageStyles from '../Page.module.css';
import styles from './LibraryPage.module.css';

const SPEEDS: Speed[] = ['bullet', 'blitz', 'rapid', 'classical', 'daily'];
const dateFormat = new Intl.DateTimeFormat('he-IL', {
  day: 'numeric',
  month: 'numeric',
  year: '2-digit',
});

/** The game library (spec 5.3): list, search, filters, delete, PGN export. */
export function LibraryPage() {
  const games = useLiveQuery(() => liveGames(), []);
  const analysed = useLiveQuery(() => analysedGameIds(), []);
  const [filters, setFiltersState] = useState(rememberedFilters);
  const [showFilters, setShowFilters] = useState(false);
  const setFilters = (f: LibraryFilters) => {
    rememberFilters(f);
    setFiltersState(f);
  };

  const header = (
    <div className={styles.header}>
      <h1 className={pageStyles.title}>
        {t('nav.library')}
        {games && games.length > 0 && (
          <small className={styles.count}> · {t('library.count', { count: games.length })}</small>
        )}
      </h1>
      <Link to="/import" className={`${controls.primary} ${styles.importButton}`}>
        {t('library.import')}
      </Link>
    </div>
  );

  if (!games) {
    return (
      <section>
        {header}
        <p className={pageStyles.muted}>{t('common.loading')}</p>
      </section>
    );
  }

  if (games.length === 0) {
    return (
      <section>
        {header}
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>{t('library.empty')}</p>
          <p className={pageStyles.muted}>{t('library.emptyHint')}</p>
          <Link to="/import" className={controls.primary}>
            {t('library.import')}
          </Link>
        </div>
      </section>
    );
  }

  const shown = filterGames(games, filters);
  const active = activeFilterCount(filters);

  return (
    <section>
      {header}
      <div className={controls.row}>
        <input
          type="search"
          className={controls.input}
          placeholder={t('library.search')}
          aria-label={t('library.search')}
          value={filters.query}
          onChange={(e) => setFilters({ ...filters, query: e.target.value })}
        />
        <button
          type="button"
          className={`${controls.secondary} ${styles.filterButton}`}
          aria-expanded={showFilters}
          onClick={() => setShowFilters(!showFilters)}
        >
          {active > 0 ? t('library.filterCount', { count: active }) : t('library.filter')}
        </button>
      </div>

      {showFilters && <FilterPanel filters={filters} onChange={setFilters} />}

      {shown.length === 0 ? (
        <p className={`${pageStyles.muted} ${styles.noMatch}`}>{t('library.noMatch')}</p>
      ) : (
        <ul className={styles.list}>
          {shown.map((g) => (
            <GameRow key={g.id} game={g} analysed={analysed?.has(g.id) ?? false} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Chips<T extends string>({
  label,
  options,
  isOn,
  onPick,
}: {
  label: StringKey;
  options: { value: T; label: StringKey }[];
  isOn: (v: T) => boolean;
  onPick: (v: T) => void;
}) {
  return (
    <fieldset className={controls.group}>
      <legend className={controls.label}>{t(label)}</legend>
      <div className={controls.chips}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            className={controls.chip}
            aria-pressed={isOn(o.value)}
            onClick={() => onPick(o.value)}
          >
            {t(o.label)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function FilterPanel({
  filters: f,
  onChange,
}: {
  filters: LibraryFilters;
  onChange: (f: LibraryFilters) => void;
}) {
  const set = (change: Partial<LibraryFilters>) => onChange({ ...f, ...change });
  return (
    <div className={styles.panel}>
      <Chips
        label="library.color"
        options={[
          { value: 'all', label: 'library.all' },
          { value: 'white', label: 'library.white' },
          { value: 'black', label: 'library.black' },
        ]}
        isOn={(v) => f.color === v}
        onPick={(color) => set({ color })}
      />
      <Chips
        label="library.outcome"
        options={[
          { value: 'all', label: 'library.all' },
          { value: 'win', label: 'library.win' },
          { value: 'loss', label: 'library.loss' },
          { value: 'draw', label: 'library.draw' },
        ]}
        isOn={(v) => f.outcome === v}
        onPick={(outcome) => set({ outcome })}
      />
      <Chips
        label="library.speeds"
        options={SPEEDS.map((s) => ({ value: s, label: `speed.${s}` as StringKey }))}
        isOn={(v) => f.speeds.includes(v)}
        onPick={(s) =>
          set({ speeds: f.speeds.includes(s) ? f.speeds.filter((x) => x !== s) : [...f.speeds, s] })
        }
      />
      <fieldset className={controls.group}>
        <legend className={controls.label}>{t('library.months')}</legend>
        <div className={controls.row}>
          <input
            type="month"
            className={controls.input}
            aria-label={t('wizard.from')}
            value={f.from}
            onChange={(e) => set({ from: e.target.value })}
          />
          <input
            type="month"
            className={controls.input}
            aria-label={t('wizard.to')}
            value={f.to}
            onChange={(e) => set({ to: e.target.value })}
          />
        </div>
      </fieldset>
      <div className={controls.row}>
        <button
          type="button"
          className={controls.secondary}
          onClick={() => onChange({ ...NO_LIBRARY_FILTERS, query: f.query })}
        >
          {t('library.clear')}
        </button>
      </div>
    </div>
  );
}

function ResultBadge({ game }: { game: Game }) {
  const outcome = outcomeOf(game);
  if (!outcome) {
    return (
      <span className={styles.result}>
        <ChessToken>{game.result}</ChessToken>
      </span>
    );
  }
  return (
    <span className={`${styles.result} ${styles[outcome]}`}>
      {t(`library.${outcome}` as StringKey)}
    </span>
  );
}

function GameRow({ game, analysed }: { game: Game; analysed: boolean }) {
  const [mode, setMode] = useState<'closed' | 'actions' | 'confirm'>('closed');
  const opponent = opponentOf(game);

  async function remove() {
    const now = new Date().toISOString();
    await db.games.update(game.id, { deletedAt: now, updatedAt: now });
  }

  return (
    <li className={styles.item}>
      <div className={styles.row}>
        <Link to={`/game/${game.id}`} className={styles.open}>
          <span
            className={`${styles.dot} ${game.userColor ? styles[game.userColor] : styles.unknown}`}
            role="img"
            aria-label={
              game.userColor === 'white'
                ? t('library.colorWhite')
                : game.userColor === 'black'
                  ? t('library.colorBlack')
                  : t('library.colorUnknown')
            }
          />
          <span className={styles.main}>
            {/* The row stays RTL; only the Latin name inside is isolated. */}
            <span className={styles.opponent}>
              <bdi>{opponent ?? `${game.white} – ${game.black}`}</bdi>
            </span>
            <span className={styles.meta}>
              {game.date && <span>{dateFormat.format(new Date(game.date))}</span>}
              {game.speed !== 'unknown' && <span>{t(`speed.${game.speed}`)}</span>}
              {analysed && <span className={styles.analysed}>✓ {t('library.analysed')}</span>}
              {!game.userColor && <span className={styles.tag}>{t('library.colorUnknown')}</span>}
              {game.exclusionReason && (
                <span className={styles.tag}>
                  {t(`library.excluded.${game.exclusionReason}` as StringKey)}
                </span>
              )}
            </span>
          </span>
          <ResultBadge game={game} />
        </Link>
        <button
          type="button"
          className={styles.more}
          aria-label={t('library.actions')}
          aria-expanded={mode !== 'closed'}
          onClick={() => setMode(mode === 'closed' ? 'actions' : 'closed')}
        >
          ⋮
        </button>
      </div>

      {mode === 'actions' && (
        <div className={`${controls.row} ${styles.actions}`}>
          <button type="button" className={controls.secondary} onClick={() => void exportPgn(game)}>
            {t('library.export')}
          </button>
          <button type="button" className={controls.secondary} onClick={() => setMode('confirm')}>
            {t('library.delete')}
          </button>
        </div>
      )}
      {mode === 'confirm' && (
        <div className={styles.actions}>
          <p className={styles.confirmText}>{t('library.confirmDelete')}</p>
          <div className={controls.row}>
            <button
              type="button"
              className={`${controls.primary} ${styles.danger}`}
              onClick={remove}
            >
              {t('library.confirmYes')}
            </button>
            <button type="button" className={controls.secondary} onClick={() => setMode('closed')}>
              {t('library.cancel')}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
