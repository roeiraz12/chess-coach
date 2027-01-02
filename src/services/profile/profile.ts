/**
 * The player profile (spec 11, A6): strengths, weaknesses, recurring mistakes and trends, summed
 * from the per-game summaries (stats.ts). Pure functions over games and summaries, no engine.
 *
 * Owner's decisions: tactics only as strengths and weaknesses (lesson 26); trend by
 * opportunities, the last 8 against the 8 before (lesson 28); "same mistake, same position"
 * includes inaccuracies with a note (lesson 29); filters are color and period only (lesson 29);
 * games against the bot are left out unless the setting includes them (A6 questions).
 */
import { db as defaultDb, getProfile, type ChessCoachDb } from '../../db/db';
import type {
  AnalysisProfile,
  Color,
  Game,
  GamePhase,
  GameStats,
  Id,
  OpeningPrincipleFlag,
  Opportunity,
  PositionKey,
  Uci,
} from '../../model/types';
import { ALGORITHM_VERSION, ENGINE_BASE, PROFILE } from '../engine/config';

export type ColorFilter = 'all' | Color;
export type PeriodFilter = 'all' | 30 | 100;
export interface ProfileFilter {
  color: ColorFilter;
  period: PeriodFilter;
}
export const ALL: ProfileFilter = { color: 'all', period: 'all' };

export type Kind = Opportunity['kind'];
export type Trend = 'improving' | 'worse' | 'stable' | 'no-data';

/** A place in a game: the profile's links open the game at this ply. */
export interface Moment {
  gameId: Id;
  ply: number;
  /** The game's date (or when it was imported), for "newest first". */
  when: string;
}

export interface ThemeStat {
  /** `${kind}:${theme}`, e.g. "attack:fork". */
  key: string;
  kind: Kind;
  theme: Opportunity['theme'];
  total: number;
  found: number;
  /** found / total, 0–100. */
  rate: number;
  /** rate minus the user's overall rate of the same kind, in points. */
  gap: number;
  mark: 'strength' | 'weakness' | null;
  trend: Trend;
  /** Newest first. */
  missed: Moment[];
}

export interface RepeatedMistake {
  positionKey: PositionKey;
  playedUci: Uci;
  /** Only inaccuracies: shown with "a quick analysis's grade" (lesson 29). */
  onlyInaccuracies: boolean;
  /** Newest first, one per game. */
  moments: Moment[];
  inLast30: boolean;
}

export interface PrincipleStat {
  flag: OpeningPrincipleFlag;
  games: number;
  /** Games where breaking it was also an inaccuracy or worse. */
  costly: number;
  moments: Moment[];
}

export interface Rate {
  moves: number;
  mistakes: number;
  /** Mistakes and blunders per 100 moves; null without moves. */
  per100: number | null;
}

export interface GameLink {
  gameId: Id;
  when: string;
  outcome: 'win' | 'draw' | 'loss';
}

export interface OpeningStat {
  name: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
}

export type Recommendation =
  | { kind: 'practice'; theme: ThemeStat }
  | { kind: 'time'; pressure: Rate; calm: Rate }
  | { kind: 'repeated'; mistakes: RepeatedMistake[] };

export interface Profile {
  coverage: {
    /** X: games in range with a fair analysis. */
    based: number;
    /** Y: games in range. X + Z = Y. */
    of: number;
    /** Z: waiting for an analysis at the app's level, or for grading again. */
    pending: number;
    /** Not in range: the user's color is unknown, or the game is excluded from the stats. */
    unknownColor: number;
    excluded: number;
  };
  /** Fewer than PROFILE.minGames analysed: a warning, and no conclusions. */
  smallSample: boolean;
  overall: Record<Kind, { total: number; found: number; rate: number }>;
  /** Every theme that had an opportunity, the most opportunities first. */
  themes: ThemeStat[];
  strengths: ThemeStat[];
  weaknesses: ThemeStat[];
  /** Moves that left a piece hanging (11.4.1), newest first. */
  hanging: Moment[];
  phases: Record<GamePhase, Rate>;
  /** Only games with clock times. */
  clock: { pressure: Rate; calm: Rate; avgMoveMs: number | null } | null;
  repeated: RepeatedMistake[];
  principles: PrincipleStat[];
  /** 11.3: games where the user stood winning / lost, and how they ended. */
  conversion: GameLink[];
  defense: GameLink[];
  lostOnTime: { lost: number; games: number };
  openings: OpeningStat[];
  /** The user's accuracy per analysed game, oldest first. */
  accuracy: { gameId: Id; when: string; accuracy: number }[];
  recommendation: Recommendation | null;
}

export interface ProfileInput {
  games: Game[];
  stats: GameStats[];
  /** The background queue's level: only analyses at it are compared (11.1). */
  level: AnalysisProfile;
  includeBots: boolean;
  showInaccuracies: boolean;
}

const when = (g: Game) => g.date ?? g.createdAt;
const newestFirst = <T extends { when: string }>(a: T, b: T) => b.when.localeCompare(a.when);
const percent = (part: number, whole: number) => (whole === 0 ? 0 : (part / whole) * 100);
const isBot = (g: Game) => g.tags.includes('bot');

/** A fair analysis (11.1): the app's level, the pinned engine build, the current rules. */
export const isFair = (s: GameStats, level: AnalysisProfile) =>
  s.profile === level &&
  s.engineBuild === ENGINE_BASE.build &&
  s.algorithmVersion === ALGORITHM_VERSION;

function outcomeOf(g: Game, color: Color): GameLink['outcome'] | null {
  if (g.result === '1/2-1/2') return 'draw';
  if (g.result === '*') return null;
  return (g.result === '1-0') === (color === 'white') ? 'win' : 'loss';
}

function rate(moves: number, mistakes: number): Rate {
  return { moves, mistakes, per100: moves === 0 ? null : (mistakes / moves) * 100 };
}

/** The last `trendWindow` opportunities against the ones before them (lesson 28). */
export function trendOf(found: boolean[]): Trend {
  const w = PROFILE.trendWindow;
  if (found.length < 2 * w) return 'no-data';
  const share = (xs: boolean[]) => percent(xs.filter(Boolean).length, xs.length);
  const change = share(found.slice(-w)) - share(found.slice(-2 * w, -w));
  if (change >= PROFILE.trendChange) return 'improving';
  if (change <= -PROFILE.trendChange) return 'worse';
  return 'stable';
}

interface Row {
  game: Game;
  stats: GameStats;
  when: string;
}

export function buildProfile(input: ProfileInput, filter: ProfileFilter = ALL): Profile {
  const fair = new Map<Id, GameStats>();
  for (const s of input.stats) if (isFair(s, input.level)) fair.set(s.gameId, s);

  const live = input.games.filter((g) => g.deletedAt === null && (input.includeBots || !isBot(g)));
  const excluded = live.filter((g) => g.excludedFromStats).length;
  const counted = live.filter((g) => !g.excludedFromStats);
  const unknownColor = counted.filter((g) => !g.userColor).length;
  const ofColor = counted
    .filter((g) => g.userColor && (filter.color === 'all' || g.userColor === filter.color))
    .sort((a, b) => when(b).localeCompare(when(a)));
  const inRange = filter.period === 'all' ? ofColor : ofColor.slice(0, filter.period);

  const toRows = (games: Game[]) =>
    games.flatMap((game): Row[] => {
      const stats = fair.get(game.id);
      return stats ? [{ game, stats, when: when(game) }] : [];
    });
  const rows = toRows(inRange);
  // The trend looks past the period filter: the window before is outside it (11.2).
  const trendRows = toRows(ofColor).reverse(); // oldest first

  const smallSample = rows.length < PROFILE.minGames;
  const themes = themeStats(rows, trendRows, smallSample);
  const rank = (a: ThemeStat, b: ThemeStat) =>
    Math.abs(b.gap) - Math.abs(a.gap) || b.total - a.total;
  const strengths = themes.filter((t) => t.mark === 'strength').sort(rank);
  const weaknesses = themes.filter((t) => t.mark === 'weakness').sort(rank);
  const overall = overallOf(rows);

  const hanging = rows
    .flatMap((r) => r.stats.hanging.map((ply) => ({ gameId: r.game.id, ply, when: r.when })))
    .sort(newestFirst);

  const phases = {} as Record<GamePhase, Rate>;
  for (const phase of ['opening', 'middlegame', 'endgame'] as const) {
    const t = rows.map((r) => r.stats.phases[phase]);
    phases[phase] = rate(
      t.reduce((n, x) => n + x.moves, 0),
      t.reduce((n, x) => n + x.mistakes, 0),
    );
  }
  const clocks = rows.flatMap((r) => (r.stats.clock ? [r.stats.clock] : []));
  const sum = (f: (c: NonNullable<GameStats['clock']>) => number) =>
    clocks.reduce((n, c) => n + f(c), 0);
  const timedMoves = sum((c) => c.timedMoves);
  const clock =
    clocks.length === 0
      ? null
      : {
          pressure: rate(
            sum((c) => c.pressure.moves),
            sum((c) => c.pressure.mistakes),
          ),
          calm: rate(
            sum((c) => c.calm.moves),
            sum((c) => c.calm.mistakes),
          ),
          avgMoveMs: timedMoves === 0 ? null : sum((c) => c.spentMs) / timedMoves,
        };

  const repeated = repeatedMistakes(rows, input.showInaccuracies);
  const link = (r: Row): GameLink[] => {
    const outcome = outcomeOf(r.game, r.stats.userColor);
    return outcome ? [{ gameId: r.game.id, when: r.when, outcome }] : [];
  };
  const conversion = rows
    .filter((r) => r.stats.winningPly !== null)
    .flatMap(link)
    .sort(newestFirst);
  const defense = rows
    .filter((r) => r.stats.losingPly !== null)
    .flatMap(link)
    .sort(newestFirst);
  const timed = rows.filter((r) => r.stats.clock);
  const lostOnTime = {
    lost: timed.filter(
      (r) =>
        /time/i.test(r.game.termination ?? '') && outcomeOf(r.game, r.stats.userColor) === 'loss',
    ).length,
    games: timed.length,
  };

  const profile: Profile = {
    coverage: {
      based: rows.length,
      of: inRange.length,
      pending: inRange.length - rows.length,
      unknownColor,
      excluded,
    },
    smallSample,
    overall,
    themes,
    strengths: strengths.slice(0, PROFILE.top),
    weaknesses: weaknesses.slice(0, PROFILE.top),
    hanging,
    phases,
    clock,
    repeated,
    principles: principleStats(rows),
    conversion,
    defense,
    lostOnTime,
    openings: openingStats(rows),
    accuracy: rows
      .flatMap((r) =>
        r.stats.accuracy === undefined
          ? []
          : [{ gameId: r.game.id, when: r.when, accuracy: r.stats.accuracy }],
      )
      .reverse(),
    recommendation: null,
  };
  profile.recommendation = smallSample ? null : recommend(profile);
  return profile;
}

function overallOf(rows: Row[]): Profile['overall'] {
  const out = {
    attack: { total: 0, found: 0, rate: 0 },
    defense: { total: 0, found: 0, rate: 0 },
  };
  for (const r of rows) {
    for (const o of r.stats.opportunities) {
      out[o.kind].total++;
      if (o.found) out[o.kind].found++;
    }
  }
  for (const k of ['attack', 'defense'] as const) out[k].rate = percent(out[k].found, out[k].total);
  return out;
}

function themeStats(rows: Row[], trendRows: Row[], smallSample: boolean): ThemeStat[] {
  const overall = overallOf(rows);
  const byKey = new Map<string, ThemeStat>();
  for (const r of rows) {
    for (const o of r.stats.opportunities) {
      const key = `${o.kind}:${o.theme}`;
      let t = byKey.get(key);
      if (!t) {
        t = { key, kind: o.kind, theme: o.theme, total: 0, found: 0, rate: 0, gap: 0 } as ThemeStat;
        t.missed = [];
        byKey.set(key, t);
      }
      t.total++;
      if (o.found) t.found++;
      else t.missed.push({ gameId: r.game.id, ply: o.ply, when: r.when });
    }
  }
  const history = new Map<string, boolean[]>();
  for (const r of trendRows) {
    for (const o of [...r.stats.opportunities].sort((a, b) => a.ply - b.ply)) {
      const key = `${o.kind}:${o.theme}`;
      history.set(key, [...(history.get(key) ?? []), o.found]);
    }
  }
  const themes = [...byKey.values()];
  for (const t of themes) {
    t.rate = percent(t.found, t.total);
    t.gap = t.rate - overall[t.kind].rate;
    t.missed.sort(newestFirst);
    t.trend = trendOf(history.get(t.key) ?? []);
    const enough = !smallSample && t.total >= PROFILE.minOpportunities;
    t.mark =
      enough && t.gap >= PROFILE.markGap
        ? 'strength'
        : enough && t.gap <= -PROFILE.markGap
          ? 'weakness'
          : null;
  }
  return themes.sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));
}

function repeatedMistakes(rows: Row[], showInaccuracies: boolean): RepeatedMistake[] {
  const recent = new Set(
    [...rows]
      .sort(newestFirst)
      .slice(0, 30)
      .map((r) => r.game.id),
  );
  const groups = new Map<
    string,
    { moments: Map<Id, Moment>; worst: boolean; p: PositionKey; u: Uci }
  >();
  for (const r of rows) {
    for (const e of r.stats.errors) {
      const key = `${e.positionKey}|${e.playedUci}`;
      const g = groups.get(key) ?? {
        moments: new Map(),
        worst: false,
        p: e.positionKey,
        u: e.playedUci,
      };
      if (!g.moments.has(r.game.id))
        g.moments.set(r.game.id, { gameId: r.game.id, ply: e.ply, when: r.when });
      if (e.classification !== 'inaccuracy') g.worst = true;
      groups.set(key, g);
    }
  }
  return [...groups.values()]
    .filter((g) => g.moments.size >= 2 && (g.worst || showInaccuracies))
    .map((g) => {
      const moments = [...g.moments.values()].sort(newestFirst);
      return {
        positionKey: g.p,
        playedUci: g.u,
        onlyInaccuracies: !g.worst,
        moments,
        inLast30: moments.some((m) => recent.has(m.gameId)),
      };
    })
    .sort(
      (a, b) =>
        b.moments.length - a.moments.length || b.moments[0]!.when.localeCompare(a.moments[0]!.when),
    );
}

function principleStats(rows: Row[]): PrincipleStat[] {
  const byFlag = new Map<OpeningPrincipleFlag, PrincipleStat>();
  for (const r of rows) {
    for (const flag of new Set(r.stats.principles.map((p) => p.flag))) {
      const mine = r.stats.principles.filter((p) => p.flag === flag);
      const s = byFlag.get(flag) ?? { flag, games: 0, costly: 0, moments: [] };
      s.games++;
      if (mine.some((p) => p.costly)) s.costly++;
      s.moments.push({ gameId: r.game.id, ply: mine[0]!.ply, when: r.when });
      byFlag.set(flag, s);
    }
  }
  const out = [...byFlag.values()];
  for (const s of out) s.moments.sort(newestFirst);
  return out.sort((a, b) => b.games - a.games);
}

function openingStats(rows: Row[]): OpeningStat[] {
  const byName = new Map<string, OpeningStat>();
  for (const r of rows) {
    const name = r.game.openingName ?? r.game.eco;
    const outcome = outcomeOf(r.game, r.stats.userColor);
    if (!name || !outcome) continue;
    const s = byName.get(name) ?? { name, games: 0, wins: 0, draws: 0, losses: 0 };
    s.games++;
    if (outcome === 'win') s.wins++;
    else if (outcome === 'draw') s.draws++;
    else s.losses++;
    byName.set(name, s);
  }
  return [...byName.values()].sort((a, b) => b.games - a.games);
}

/**
 * One recommendation, from rules in code (A6), each linked to its data: the top weakness; then
 * mistakes in time pressure at least twice as often as without; then a mistake repeated in the
 * same position; then the theme missed most often (at least 3 times).
 */
export function recommend(p: Profile): Recommendation | null {
  const top = p.weaknesses[0];
  if (top) return { kind: 'practice', theme: top };
  const c = p.clock;
  if (
    c &&
    c.pressure.moves >= 20 &&
    c.calm.per100 !== null &&
    c.pressure.per100 !== null &&
    c.pressure.per100 >= 2 * c.calm.per100 &&
    c.pressure.mistakes > 0
  ) {
    return { kind: 'time', pressure: c.pressure, calm: c.calm };
  }
  const repeated = p.repeated.filter((r) => !r.onlyInaccuracies);
  if (repeated.length > 0) return { kind: 'repeated', mistakes: repeated };
  const missed = [...p.themes].sort((a, b) => b.missed.length - a.missed.length)[0];
  if (missed && missed.missed.length >= 3) return { kind: 'practice', theme: missed };
  return null;
}

/** Everything the profile needs from the database: games, summaries and the settings. */
export async function loadProfileInput(database: ChessCoachDb = defaultDb): Promise<ProfileInput> {
  const [games, stats, { settings }] = await Promise.all([
    database.games.toArray(),
    database.gameStats.toArray(),
    getProfile(database),
  ]);
  return {
    games,
    stats,
    level: settings.analysisProfile,
    includeBots: settings.profileIncludesBots ?? false,
    showInaccuracies: settings.showInaccuracies,
  };
}
