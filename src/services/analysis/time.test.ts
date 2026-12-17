import { parseGames } from '../pgn/parse';
import { mainline } from '../pgn/tree';
import { moveTimes, parseTimeControl, pressureLineMs } from './time';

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
