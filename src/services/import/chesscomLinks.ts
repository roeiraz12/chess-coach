import type { ImportFilters, IsoDate } from '../../model/types';

/** A month as "YYYY-MM" (the value of <input type="month">). */
export type Month = string;

export const MAX_MONTHS = 36;

export function currentMonth(now = new Date()): Month {
  return now.toISOString().slice(0, 7);
}

/** Every month from `from` to `to`, both included, oldest first (order fixed if reversed). */
export function monthsBetween(from: Month, to: Month): Month[] {
  const [a, b] = from <= to ? [from, to] : [to, from];
  const months: Month[] = [];
  let [y, m] = a.split('-').map(Number) as [number, number];
  while (months.length < MAX_MONTHS) {
    const month = `${y}-${String(m).padStart(2, '0')}`;
    months.push(month);
    if (month >= b) break;
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return months;
}

/**
 * Chess.com's public monthly archive (spec 4.5). The app never fetches it itself:
 * the user opens it, the browser downloads the file, and the user uploads it.
 */
export function monthArchiveUrl(username: string, month: Month): string {
  const [y, m] = month.split('-');
  const user = encodeURIComponent(username.trim().toLowerCase());
  return `https://api.chess.com/pub/player/${user}/games/${y}/${m}/pgn`;
}

/** The month range as a date filter: from the first moment of `from` to the last of `to`. */
export function monthRange(from: Month, to: Month): Pick<ImportFilters, 'dateFrom' | 'dateTo'> {
  const months = monthsBetween(from, to);
  const last = months[months.length - 1]!;
  const [y, m] = last.split('-').map(Number) as [number, number];
  const end: IsoDate = new Date(Date.UTC(y, m, 1) - 1).toISOString();
  return { dateFrom: `${months[0]}-01T00:00:00.000Z`, dateTo: end };
}

const monthFormat = new Intl.DateTimeFormat('he-IL', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "2026-10" → "אוקטובר 2026". */
export function monthLabel(month: Month): string {
  return monthFormat.format(new Date(`${month}-01T00:00:00Z`));
}
