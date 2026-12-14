import {
  monthArchiveUrl,
  monthLabel,
  monthRange,
  monthsBetween,
  MAX_MONTHS,
} from './chesscomLinks';

describe('Chess.com monthly links', () => {
  it('lists months across a year boundary', () => {
    expect(monthsBetween('2025-11', '2026-02')).toEqual([
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
    expect(monthsBetween('2026-02', '2025-12')).toEqual(['2025-12', '2026-01', '2026-02']);
    expect(monthsBetween('2026-05', '2026-05')).toEqual(['2026-05']);
    expect(monthsBetween('2000-01', '2026-01')).toHaveLength(MAX_MONTHS);
  });

  it('builds the archive url', () => {
    expect(monthArchiveUrl(' Coach_Tester ', '2026-11')).toBe(
      'https://api.chess.com/pub/player/coach_tester/games/2026/11/pgn',
    );
  });

  it('turns months into a date range', () => {
    expect(monthRange('2026-11', '2026-12')).toEqual({
      dateFrom: '2026-11-01T00:00:00.000Z',
      dateTo: '2026-12-31T23:59:59.999Z',
    });
    expect(monthRange('2028-02', '2028-02').dateTo).toBe('2028-02-29T23:59:59.999Z');
  });

  it('names a month in Hebrew', () => {
    expect(monthLabel('2026-10')).toBe('אוקטובר 2026');
  });
});
