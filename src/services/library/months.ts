import type { ImportFilters, IsoDate } from '../../model/types';

/** A month as "YYYY-MM". Used by the library's month filter. */
export type Month = string;

export const MAX_MONTHS = 36;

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
