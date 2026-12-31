import { localDay, monthLabel, monthOf } from './months';

describe('months', () => {
  it('a day and a month are those of the clock on the wall, also at their edges', () => {
    // Built from local time, so this holds in every time zone.
    const first = new Date(2026, 0, 1, 0, 30).toISOString();
    const last = new Date(2026, 0, 31, 23, 30).toISOString();
    expect([localDay(first), localDay(last)]).toEqual(['2026-01-01', '2026-01-31']);
    expect([monthOf(first), monthOf(last)]).toEqual(['2026-01', '2026-01']);
  });

  it('names a month in Hebrew', () => {
    expect(monthLabel('2026-10')).toBe('אוקטובר 2026');
  });
});
