import type { Game, GameResult, IsoDate, Speed } from '../../model/types';

const STANDARD_START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** The fields of a Game that come straight from the PGN headers. */
export type HeaderFields = Pick<
  Game,
  | 'white'
  | 'black'
  | 'whiteElo'
  | 'blackElo'
  | 'result'
  | 'termination'
  | 'date'
  | 'timeControl'
  | 'speed'
  | 'variant'
  | 'startFen'
  | 'eco'
  | 'platform'
  | 'platformGameUrl'
>;

/**
 * Chess.com's speed classes, from the estimated game length: base + 40 × increment, in seconds.
 * Under 3 minutes bullet, under 10 blitz, up to 60 rapid. "1/86400" (moves per seconds) is daily.
 */
export function speedFromTimeControl(tc: string | undefined): Speed {
  if (!tc || tc === '-' || tc === '?') return 'unknown';
  if (tc.includes('/')) return 'daily';
  const m = /^(\d+)(?:\+(\d+))?$/.exec(tc);
  if (!m) return 'unknown';
  const estimate = Number(m[1]) + 40 * Number(m[2] ?? 0);
  if (estimate < 180) return 'bullet';
  if (estimate < 600) return 'blitz';
  if (estimate <= 3600) return 'rapid';
  return 'classical';
}

/** "2026.10.31" (+ "20:18:16") → ISO in UTC. Unknown parts ("????.??.??") → null. */
export function dateFromHeaders(h: Record<string, string>): IsoDate | null {
  const day = h.UTCDate ?? h.Date;
  const m = day && /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(day);
  if (!m) return null;
  const time =
    h.UTCDate && h.UTCTime && /^\d{2}:\d{2}:\d{2}$/.test(h.UTCTime) ? h.UTCTime : '00:00:00';
  const iso = `${m[1]}-${m[2]}-${m[3]}T${time}.000Z`;
  return Number.isNaN(Date.parse(iso)) ? null : iso;
}

function resultOf(r: string | undefined): GameResult {
  return r === '1-0' || r === '0-1' || r === '1/2-1/2' ? r : '*';
}

function eloOf(v: string | undefined): number | undefined {
  return v && /^\d+$/.test(v) ? Number(v) : undefined;
}

/**
 * Chess960 is marked with a Variant header. A game that starts from another position (SetUp/FEN)
 * without a variant name is "other". Both are skipped by default (spec 4.5).
 */
function variantOf(h: Record<string, string>): Game['variant'] {
  const v = h.Variant?.toLowerCase();
  if (v && v.includes('960')) return 'chess960';
  if (v && v !== 'standard' && v !== 'chess') return 'other';
  if (h.FEN && h.FEN.trim() !== STANDARD_START) return 'other';
  return 'standard';
}

function platformOf(h: Record<string, string>): Game['platform'] {
  const site = (h.Site ?? '').toLowerCase();
  if (site.includes('chess.com')) return 'chess.com';
  if (site.includes('lichess.org')) return 'lichess';
  return 'other';
}

export function fieldsFromHeaders(h: Record<string, string>): HeaderFields {
  const url = h.Link ?? (h.Site?.startsWith('http') ? h.Site : undefined);
  return {
    white: h.White && h.White !== '?' ? h.White : '',
    black: h.Black && h.Black !== '?' ? h.Black : '',
    whiteElo: eloOf(h.WhiteElo),
    blackElo: eloOf(h.BlackElo),
    result: resultOf(h.Result),
    termination: h.Termination,
    date: dateFromHeaders(h),
    timeControl: h.TimeControl && h.TimeControl !== '-' ? h.TimeControl : undefined,
    speed: speedFromTimeControl(h.TimeControl),
    variant: variantOf(h),
    startFen: h.FEN,
    eco: h.ECO && h.ECO !== '?' ? h.ECO : undefined,
    platform: platformOf(h),
    platformGameUrl: url,
  };
}
