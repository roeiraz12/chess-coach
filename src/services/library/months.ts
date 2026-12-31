import type { IsoDate } from '../../model/types';

/** A month as "YYYY-MM". Used by the library's month filter. */
export type Month = string;

/** The day where the user is, "YYYY-MM-DD": a game at 23:30 UTC was played on the next day here. */
export function localDay(date: IsoDate | Date): string {
  const d = new Date(date);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** The month of a game as the library shows its date. */
export const monthOf = (date: IsoDate): Month => localDay(date).slice(0, 7);

const monthFormat = new Intl.DateTimeFormat('he-IL', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "2026-10" → "אוקטובר 2026". */
export function monthLabel(month: Month): string {
  return monthFormat.format(new Date(`${month}-01T00:00:00Z`));
}
