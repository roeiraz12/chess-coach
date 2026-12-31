import { memo, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, liveGames } from '../../db/db';
import { analysedGameIds, queueStore } from '../../services/analysis/queue';
import { ChessToken } from '../../components/ChessToken';
import { useLockPageScroll } from '../../components/useLockPageScroll';
import { exportPgn } from '../../services/library/exportPgn';
import { monthLabel, monthOf } from '../../services/library/months';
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
import type { Progress } from '../../services/analysis/analyseGame';
import controls from '../../components/controls.module.css';
import pageStyles from '../Page.module.css';
import styles from './LibraryPage.module.css';

const LRI = '\u2066';
const PDI = '\u2069';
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
  const queue = useSyncExternalStore(queueStore.subscribe, queueStore.get);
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

      {showFilters && (
        <FilterSheet
          filters={filters}
          games={games}
          matching={shown.length}
          onChange={setFilters}
          onClose={() => setShowFilters(false)}
        />
      )}

      {shown.length === 0 ? (
        <p className={`${pageStyles.muted} ${styles.noMatch}`}>{t('library.noMatch')}</p>
      ) : (
        <ul className={styles.list}>
          {shown.map((g) => (
            <GameRow
              key={g.id}
              game={g}
              analysed={g.accuracy !== undefined || (analysed?.has(g.id) ?? false)}
              progress={
                queue.current?.gameId === g.id ? (queue.current.progress ?? null) : undefined
              }
            />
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

/**
 * Filters in a sheet over the page (owner's feedback: the inline panel ran past the edges and
 * the list changing under it could not be seen). The bottom button says how many games match
 * and closes the sheet. Only the speeds and months found in the library are offered.
 */
function FilterSheet({
  filters: f,
  games,
  matching,
  onChange,
  onClose,
}: {
  filters: LibraryFilters;
  games: Game[];
  matching: number;
  onChange: (f: LibraryFilters) => void;
  onClose: () => void;
}) {
  useLockPageScroll();
  const set = (change: Partial<LibraryFilters>) => onChange({ ...f, ...change });
  const speeds = SPEEDS.filter((sp) => games.some((g) => g.speed === sp));
  const months = [...new Set(games.flatMap((g) => (g.date ? [monthOf(g.date)] : [])))]
    .sort()
    .reverse();
  const month = f.from && f.from === f.to ? f.from : '';

  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-label={t('library.filter')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.sheetBody}>
          <Chips
            label="library.sort"
            options={[
              { value: 'date', label: 'library.sort.date' },
              { value: 'accuracy-down', label: 'library.sort.accuracyDown' },
              { value: 'accuracy-up', label: 'library.sort.accuracyUp' },
            ]}
            isOn={(v) => f.sort === v}
            onPick={(sort) => set({ sort })}
          />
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
          {speeds.length > 1 && (
            <Chips
              label="library.speeds"
              options={speeds.map((sp) => ({ value: sp, label: `speed.${sp}` as StringKey }))}
              isOn={(v) => f.speeds.includes(v)}
              onPick={(sp) =>
                set({
                  speeds: f.speeds.includes(sp)
                    ? f.speeds.filter((x) => x !== sp)
                    : [...f.speeds, sp],
                })
              }
            />
          )}
          {months.length > 1 && (
            <div className={controls.group}>
              <label htmlFor="lib-month" className={controls.label}>
                {t('library.month')}
              </label>
              <select
                id="lib-month"
                className={controls.input}
                value={month}
                onChange={(e) => set({ from: e.target.value, to: e.target.value })}
              >
                <option value="">{t('library.allMonths')}</option>
                {months.map((m) => (
                  <option key={m} value={m}>
                    {monthLabel(m)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        <div className={`${controls.row} ${styles.sheetFooter}`}>
          <button
            type="button"
            className={controls.secondary}
            onClick={() => onChange({ ...NO_LIBRARY_FILTERS, query: f.query })}
          >
            {t('library.clear')}
          </button>
          <button type="button" className={controls.primary} onClick={onClose}>
            {t('library.showGames', { count: matching })}
          </button>
        </div>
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

/** The user's accuracy in the game; both sides ("white / black") when their color is unknown. */
function accuracyText(game: Game): string | undefined {
  const a = game.accuracy;
  if (!a) return undefined;
  const one = (v: number | undefined) => (v === undefined ? '–' : v.toFixed(1));
  if (game.userColor) return a[game.userColor] === undefined ? undefined : one(a[game.userColor]);
  return `${one(a.white)} / ${one(a.black)}`;
}

/**
 * A game in the library. An analysed game's row has its own background and shows the user's
 * accuracy; while the engine works on a game, that background fills the row with the progress
 * (owner's choice, A3). `progress`: undefined = not being analysed now, null = just started.
 * memo: every analysed position draws the page again, and only the running game's row changes.
 */
const GameRow = memo(function GameRow({
  game,
  analysed,
  progress,
}: {
  game: Game;
  analysed: boolean;
  progress?: Progress | null;
}) {
  const [mode, setMode] = useState<'closed' | 'actions' | 'confirm'>('closed');
  const opponent = opponentOf(game);
  const accuracy = accuracyText(game);
  const running = progress !== undefined;

  async function remove() {
    const now = new Date().toISOString();
    await db.games.update(game.id, { deletedAt: now, updatedAt: now });
  }

  return (
    <li className={styles.item} data-analysed={analysed && !running}>
      {running && (
        <span
          className={styles.fill}
          aria-hidden="true"
          style={{ inlineSize: `${progress ? (100 * progress.done) / progress.total : 0}%` }}
        />
      )}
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
              {accuracy && (
                <span className={styles.accuracy}>
                  {t('library.accuracy', { value: LRI + accuracy + PDI })}
                </span>
              )}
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
});
