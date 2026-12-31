import { newSrs, schedule, tomorrow } from './srs';

const now = new Date('2026-12-22T10:00:00');
const daysUntil = (due: string, from: Date) =>
  Math.round((new Date(due).getTime() - from.getTime()) / 86_400_000);

describe('scheduling training items (FSRS, days only)', () => {
  it('starts a new item due now', () => {
    expect(newSrs(now)).toMatchObject({ state: 'new', reps: 0, due: now.toISOString() });
  });

  it('brings a miss back tomorrow, a find with a hint soon, a clean find later', () => {
    expect(daysUntil(schedule(newSrs(now), 'wrong', now).due, now)).toBe(1);
    expect(daysUntil(schedule(newSrs(now), 'hint', now).due, now)).toBe(1);
    expect(daysUntil(schedule(newSrs(now), 'correct', now).due, now)).toBe(2);
  });

  it('spaces clean finds out, and a later miss counts as a lapse', () => {
    let s = schedule(newSrs(now), 'correct', now);
    const second = new Date(s.due);
    s = schedule(s, 'correct', second);
    expect(daysUntil(s.due, second)).toBeGreaterThan(5);
    const third = new Date(s.due);
    s = schedule(s, 'wrong', third);
    expect(s.lapses).toBe(1);
    expect(daysUntil(s.due, third)).toBeLessThanOrEqual(2);
  });

  it('a skip is not a grade: the item only moves to tomorrow', () => {
    const s = schedule(newSrs(now), 'skipped', now);
    expect(s).toMatchObject({ reps: 0, state: 'new', due: tomorrow(now).toISOString() });
    expect(new Date(s.due).getHours()).toBe(0);
  });

  it('a miss comes back tomorrow also after good finds', () => {
    let s = newSrs(now);
    let at = now;
    for (let i = 0; i < 4; i++) {
      s = schedule(s, 'correct', at);
      at = new Date(s.due);
      expect(daysUntil(schedule(s, 'wrong', at).due, at)).toBe(1);
    }
  });
});
