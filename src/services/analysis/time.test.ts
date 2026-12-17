import { parseGames } from '../pgn/parse';
import { mainline } from '../pgn/tree';
import { moveTimes, parseTimeControl, pressureLineMs, timeMarks, type MarkInput } from './time';

const lineOf = (pgn: string) => {
  const [g] = parseGames(pgn);
  if (!g?.ok) throw new Error('parse');
  return mainline(g.tree);
};

describe('time per move', () => {
  it('reads the time control; daily and unknown games have none', () => {
    expect(parseTimeControl('600')).toEqual({ baseMs: 600_000, incrementMs: 0 });
    expect(parseTimeControl('180+2')).toEqual({ baseMs: 180_000, incrementMs: 2000 });
    expect(parseTimeControl('1/259200')).toBeNull();
    expect(parseTimeControl(undefined)).toBeNull();
  });

  it('puts the pressure line at 10% of the base time, never under 30 seconds', () => {
    expect(pressureLineMs({ baseMs: 600_000, incrementMs: 0 })).toBe(60_000);
    expect(pressureLineMs({ baseMs: 180_000, incrementMs: 2000 })).toBe(30_000); // 18 s → 30 s
  });

  it('takes each move from the mover’s clocks, with the increment', () => {
    const line = lineOf(
      '1. e4 {[%clk 0:02:58]} e5 {[%clk 0:02:59]} 2. Nf3 {[%clk 0:02:40]} Nc6 {[%clk 0:00:20]} *',
    );
    const times = moveTimes(line, { baseMs: 180_000, incrementMs: 2000 });
    expect(times.map((t) => t?.spentMs)).toEqual([4000, 3000, 20_000, 161_000]);
    expect(times.map((t) => t?.underPressure)).toEqual([false, false, false, false]);
    // Black's next move starts from 20 s: under the 30 s line.
    const more = lineOf(
      '1. e4 {[%clk 0:02:58]} e5 {[%clk 0:00:25]} 2. Nf3 {[%clk 0:02:40]} Nc6 {[%clk 0:00:20]} *',
    );
    expect(moveTimes(more, { baseMs: 180_000, incrementMs: 0 })[3]?.underPressure).toBe(true);
  });

  it('has no time without a clock or a time control', () => {
    const line = lineOf('1. e4 e5 *');
    expect(moveTimes(line, { baseMs: 600_000, incrementMs: 0 })).toEqual([null, null]);
    expect(moveTimes(lineOf('1. e4 {[%clk 0:09:58]} e5 *'), null)).toEqual([null, null]);
  });
});

describe('time marks', () => {
  const tc = { baseMs: 600_000, incrementMs: 0 };
  /** 12 ordinary moves of 10 s by the user (median 10 s), at odd plies from 21 on. */
  const ordinary = (): MarkInput[] =>
    Array.from({ length: 12 }, (_, i) => ({
      ply: 21 + 2 * i,
      isUserMove: true,
      isBook: false,
      timeSpentMs: 10_000,
      underTimePressure: false,
      drop: 0,
      forced: false,
    }));
  const move = (ply: number, seconds: number, drop: number, extra: Partial<MarkInput> = {}) => ({
    ply,
    isUserMove: true,
    isBook: false,
    timeSpentMs: seconds * 1000,
    underTimePressure: false,
    drop,
    forced: false,
    ...extra,
  });

  it('marks a fast mistake as rushed and a long think that went wrong as long', () => {
    const marks = timeMarks(
      [...ordinary(), move(51, 3, 18), move(53, 40, 12), move(55, 8, 12), move(57, 40, 4)],
      tc,
    );
    // 3 s ≤ max(5 s, 3 s): rushed. 40 s ≥ max(25 s, 25 s): long. 8 s is ordinary. A long
    // think that cost 4 points is not a mistake.
    expect([...marks]).toEqual([
      [51, 'rushed'],
      [53, 'long'],
    ]);
  });

  it('leaves out time pressure, book moves, forced moves and the opponent', () => {
    const marks = timeMarks(
      [
        ...ordinary(),
        move(51, 2, 20, { underTimePressure: true }),
        move(53, 2, 20, { isBook: true }),
        move(55, 2, 20, { forced: true }),
        move(56, 2, 20, { isUserMove: false }),
      ],
      tc,
    );
    expect(marks.size).toBe(0);
  });

  it('asks a blunder of a rushed move in the first 5 moves, and keeps the 3 costliest', () => {
    expect(timeMarks([...ordinary(), move(7, 2, 12)], tc).size).toBe(0);
    expect(timeMarks([...ordinary(), move(7, 2, 16)], tc).get(7)).toBe('rushed');
    const many = [20, 30, 15, 25].map((drop, i) => move(61 + 2 * i, 2, drop));
    expect([...timeMarks([...ordinary(), ...many], tc).keys()]).toEqual([63, 67, 61]);
  });

  it('with few moves, measures against base time / 60 (10 s for 10 minutes)', () => {
    // 3 ordinary moves of 60 s: too few for a median, so "usual" is 10 s, not 60 s.
    const few = [move(21, 60, 0), move(23, 60, 0), move(25, 60, 0), move(27, 4, 15)];
    expect(timeMarks(few, tc).get(27)).toBe('rushed');
  });
});
