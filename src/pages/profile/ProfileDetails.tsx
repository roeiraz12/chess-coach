import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { t, type StringKey } from '../../i18n/t';
import { useProfile } from '../../hooks/useProfile';
import { ChessToken } from '../../components/ChessToken';
import { SwipeTabs } from '../../components/SwipeTabs/SwipeTabs';
import { PROFILE } from '../../services/engine/config';
import { sanOfUci } from '../../services/game/position';
import { displaySan } from '../../services/pgn/notation';
import type {
  GameLink,
  Kind,
  Moment,
  Profile,
  Rate,
  ThemeStat,
} from '../../services/profile/profile';
import {
  missedName,
  themeName,
  usePractice,
  useProfileData,
  useProfileFilter,
} from './useProfileData';
import { AccuracyChart } from './AccuracyChart';
import controls from '../../components/controls.module.css';
import pageStyles from '../Page.module.css';
import styles from './ProfileDetails.module.css';

const PAGES = ['attack', 'defense', 'phases', 'mistakes', 'trends'] as const;
type Page = (typeof PAGES)[number];

const dateFormat = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'numeric' });
const shortDate = (when: string) => dateFormat.format(new Date(when));

/**
 * "Full details" (lesson 30): five pages, attack, defense, phases, mistakes and trends, with
 * tabs on top, a swipe, or previous / next below. Each page fits one phone screen.
 */
export function ProfileDetails() {
  const { filter } = useProfileFilter();
  const profile = useProfileData(filter);
  const [params, setParams] = useSearchParams();
  const index = Math.max(0, PAGES.indexOf(params.get('page') as Page));
  const go = (i: number) => {
    const next = new URLSearchParams(params);
    next.set('page', PAGES[i]!);
    setParams(next, { replace: true });
  };
  const back = new URLSearchParams(params);
  back.delete('page');
  const practice = usePractice();
  const page = PAGES[index]!;

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <Link to={`/profile?${back.toString()}`} className={controls.back}>
          {t('profile.back')}
        </Link>
        <h1 className={pageStyles.title}>{t('profile.detailsTitle')}</h1>
      </header>
      <p className={styles.muted}>
        {t(`profile.color.${filter.color}`)} · {t(`profile.period.${filter.period}`)}
      </p>
      <SwipeTabs
        label={t('profile.detailsTitle')}
        index={index}
        onChange={go}
        tabs={PAGES.map((p) => ({ key: p, label: t(`profile.page.${p}`) }))}
      >
        {profile &&
          (page === 'attack' || page === 'defense' ? (
            <ThemesPage profile={profile} kind={page} onPractice={practice.start} />
          ) : page === 'phases' ? (
            <PhasesPage profile={profile} />
          ) : page === 'mistakes' ? (
            <MistakesPage profile={profile} />
          ) : (
            <TrendsPage profile={profile} />
          ))}
        {practice.none && (
          <p role="alert" className={styles.muted}>
            {t('profile.practiceNone')}
          </p>
        )}
      </SwipeTabs>
      <nav className={styles.pager} aria-label={t('profile.detailsTitle')}>
        <button
          type="button"
          className={controls.secondary}
          disabled={index === 0}
          onClick={() => go(index - 1)}
        >
          {t('profile.prev')}
        </button>
        <span className={styles.count}>
          <ChessToken>{`${index + 1}/${PAGES.length}`}</ChessToken>
        </span>
        <button
          type="button"
          className={controls.primary}
          disabled={index === PAGES.length - 1}
          onClick={() => go(index + 1)}
        >
          {t('profile.next')}
        </button>
      </nav>
    </section>
  );
}

/** Opens the game at the moment: the position before the move, where its grade shows. */
function MomentLink({ m, label }: { m: Moment; label?: string }) {
  return (
    <Link to={`/game/${m.gameId}?ply=${m.ply - 1}`} className={styles.chip}>
      {label ?? (
        <>
          {shortDate(m.when)} · <ChessToken>{`${Math.ceil(m.ply / 2)}.`}</ChessToken>
        </>
      )}
    </Link>
  );
}

function GameLinkChip({ g }: { g: GameLink }) {
  return (
    <Link to={`/game/${g.gameId}`} className={`${styles.chip} ${styles[g.outcome]}`}>
      {shortDate(g.when)} · {t(`profile.outcome.${g.outcome}`)}
    </Link>
  );
}

/** Attack or defense: every theme against the overall rate of its kind (11.2). */
function ThemesPage({
  profile,
  kind,
  onPractice,
}: {
  profile: Profile;
  kind: Kind;
  onPractice: (moments: Moment[]) => void;
}) {
  const themes = profile.themes.filter((th) => th.kind === kind);
  const overall = profile.overall[kind];
  if (themes.length === 0) return <p className={styles.empty}>{t('profile.noData')}</p>;
  return (
    <div className={styles.body}>
      <p className={styles.muted}>
        {t(`profile.overall.${kind}`, { rate: Math.round(overall.rate) })}
      </p>
      <ul className={styles.rows}>
        {themes.map((th) => (
          <li key={th.key}>
            <ThemeRow theme={th} onPractice={onPractice} />
          </li>
        ))}
      </ul>
      <p className={styles.note}>{t(`profile.explain.${kind}`)}</p>
    </div>
  );
}

/** A theme; a tap practises its missed moments (lesson 29). */
function ThemeRow({
  theme,
  onPractice,
}: {
  theme: ThemeStat;
  onPractice: (moments: Moment[]) => void;
}) {
  const enough = theme.total >= PROFILE.minOpportunities;
  return (
    <button
      type="button"
      className={styles.row}
      disabled={theme.missed.length === 0}
      onClick={() => onPractice(theme.missed)}
      aria-label={`${t(themeName(theme))}: ${theme.found}/${theme.total}. ${t('profile.practice')}`}
    >
      <span className={styles.rowHead}>
        <strong>{t(themeName(theme))}</strong>
        {theme.mark && (
          <span className={`${styles.badge} ${styles[theme.mark]}`}>
            {t(`profile.mark.${theme.mark}`)}
          </span>
        )}
        <span className={styles.value}>
          <ChessToken>{`${theme.found}/${theme.total}`}</ChessToken>
        </span>
      </span>
      {enough ? (
        <span className={styles.bar} aria-hidden>
          <span style={{ inlineSize: `${theme.rate}%` }} />
        </span>
      ) : (
        <span className={styles.muted}>{t('profile.few', { n: theme.total })}</span>
      )}
    </button>
  );
}

const per100 = (r: Rate) => (r.per100 === null ? '—' : String(Math.round(r.per100)));

/** Mistakes per 100 moves in each phase, and with / without time pressure (11.4.2, 11.5). */
function PhasesPage({ profile }: { profile: Profile }) {
  const phases = (['opening', 'middlegame', 'endgame'] as const).map(
    (p) => [p, profile.phases[p]] as const,
  );
  const top = Math.max(1, ...phases.map(([, r]) => r.per100 ?? 0));
  const c = profile.clock;
  const ratio = c && c.pressure.per100 && c.calm.per100 ? c.pressure.per100 / c.calm.per100 : null;
  return (
    <div className={styles.body}>
      <h2 className={styles.h2}>{t('profile.phasesTitle')}</h2>
      <ul className={styles.rows}>
        {phases.map(([p, r]) => (
          <li key={p} className={styles.static}>
            <span className={styles.rowHead}>
              <strong>{t(`profile.phase.${p}`)}</strong>
              <span className={styles.value}>{per100(r)}</span>
            </span>
            <span className={styles.bar} aria-hidden>
              <span style={{ inlineSize: `${((r.per100 ?? 0) / top) * 100}%` }} />
            </span>
          </li>
        ))}
      </ul>
      <h2 className={styles.h2}>{t('profile.timeTitle')}</h2>
      {c ? (
        <ul className={styles.facts}>
          <li>
            {t('profile.pressure', { p: per100(c.pressure), c: per100(c.calm) })}
            {ratio !== null && ratio >= 1.5 && (
              <strong> {t('profile.pressureTimes', { x: ratio.toFixed(1) })}</strong>
            )}
          </li>
          {c.avgMoveMs !== null && (
            <li>{t('profile.avgMove', { s: Math.round(c.avgMoveMs / 1000) })}</li>
          )}
          <li>
            {t('profile.lostOnTime', {
              n: profile.lostOnTime.lost,
              of: profile.lostOnTime.games,
            })}
          </li>
        </ul>
      ) : (
        <p className={styles.muted}>{t('profile.noClock')}</p>
      )}
    </div>
  );
}

const MAX_ROWS = 2;
/** Three links fit one row on a 360px screen. */
const MAX_CHIPS = 3;

/** Recurring mistakes (11.4): missed themes, same mistake in the same position, principles. */
function MistakesPage({ profile }: { profile: Profile }) {
  const notation = useProfile()?.settings.moveNotation ?? 'figurine';
  const missed: { name: StringKey; moments: Moment[] }[] = [
    ...profile.themes
      .filter((th) => th.missed.length > 0)
      .map((th) => ({ name: missedName(th), moments: th.missed })),
    ...(profile.hanging.length > 0
      ? [{ name: 'profile.hanging' as StringKey, moments: profile.hanging }]
      : []),
  ]
    .sort((a, b) => b.moments.length - a.moments.length)
    .slice(0, MAX_ROWS);
  return (
    <div className={styles.body}>
      <h2 className={styles.h2}>{t('profile.byTheme')}</h2>
      {missed.length === 0 && <p className={styles.muted}>{t('profile.noneYet')}</p>}
      {missed.map((row) => (
        <div key={row.name} className={styles.block}>
          <strong>
            {t(row.name)}: {row.moments.length}
          </strong>
          <div className={styles.chips}>
            {row.moments.slice(0, MAX_CHIPS).map((m) => (
              <MomentLink key={`${m.gameId}-${m.ply}`} m={m} />
            ))}
          </div>
        </div>
      ))}

      <h2 className={styles.h2}>{t('profile.samePosition')}</h2>
      {profile.repeated.length === 0 && <p className={styles.muted}>{t('profile.noneYet')}</p>}
      {profile.repeated.slice(0, MAX_ROWS).map((r) => {
        const san = sanOfUci(r.positionKey, r.playedUci);
        return (
          <div key={`${r.positionKey}|${r.playedUci}`} className={styles.inline}>
            <span className={styles.grow}>
              <strong>
                <ChessToken>{san ? displaySan(san, notation) : r.playedUci}</ChessToken>
              </strong>{' '}
              · {t('profile.inGames', { n: r.moments.length })} ·{' '}
              {t('profile.lastTime', { date: shortDate(r.moments[0]!.when) })}
              {r.onlyInaccuracies && (
                <span className={styles.note}> · {t('profile.quickGrade')}</span>
              )}
            </span>
            <MomentLink m={r.moments[0]!} label={t('profile.checkDeeper')} />
          </div>
        );
      })}

      <h2 className={styles.h2}>{t('profile.principles')}</h2>
      {profile.principles.length === 0 && <p className={styles.muted}>{t('profile.noneYet')}</p>}
      {profile.principles.slice(0, MAX_ROWS).map((p) => (
        <div key={p.flag} className={styles.inline}>
          <span className={styles.grow}>
            {t(`profile.flag.${p.flag}`, { n: p.games })}{' '}
            {p.costly > 0 && t('profile.costly', { n: p.costly })}
          </span>
          <MomentLink m={p.moments[0]!} />
        </div>
      ))}
    </div>
  );
}

const SPANS = [10, 30, 100] as const;

/** Accuracy over the last 10 / 30 / 100 games, converting wins, holding lost positions, openings. */
function TrendsPage({ profile }: { profile: Profile }) {
  const [span, setSpan] = useState<(typeof SPANS)[number]>(30);
  const points = profile.accuracy.slice(-span);
  const won = profile.conversion.filter((g) => g.outcome === 'win').length;
  const held = profile.defense.filter((g) => g.outcome !== 'loss').length;
  return (
    <div className={styles.body}>
      <div className={styles.spanRow}>
        <h2 className={styles.h2}>{t('profile.accuracy')}</h2>
        <div className={controls.chips}>
          {SPANS.map((s) => (
            <button
              key={s}
              type="button"
              className={controls.chip}
              aria-pressed={span === s}
              onClick={() => setSpan(s)}
            >
              {s}
            </button>
          ))}
        </div>
      </div>
      {points.length >= 2 ? (
        <AccuracyChart values={points.map((p) => p.accuracy)} />
      ) : (
        <p className={styles.muted}>{t('profile.noData')}</p>
      )}
      <div className={styles.block}>
        <strong>{t('profile.conversion', { n: won, of: profile.conversion.length })}</strong>
        <div className={styles.chips}>
          {profile.conversion.slice(0, MAX_CHIPS).map((g) => (
            <GameLinkChip key={g.gameId} g={g} />
          ))}
        </div>
      </div>
      <div className={styles.block}>
        <strong>{t('profile.defense', { n: held, of: profile.defense.length })}</strong>
        <div className={styles.chips}>
          {profile.defense.slice(0, MAX_CHIPS).map((g) => (
            <GameLinkChip key={g.gameId} g={g} />
          ))}
        </div>
      </div>
      {profile.openings.length > 0 && (
        <>
          <h2 className={styles.h2}>{t('profile.openings')}</h2>
          <ul className={styles.facts}>
            {profile.openings.slice(0, 2).map((o) => (
              <li key={o.name} className={styles.inline}>
                <span className={styles.grow}>
                  <bdi>{o.name}</bdi>
                </span>
                <ChessToken>{`${o.wins}-${o.draws}-${o.losses}`}</ChessToken>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
