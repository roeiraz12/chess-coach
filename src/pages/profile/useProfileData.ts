import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { t, type StringKey } from '../../i18n/t';
import { startPractice } from '../../services/profile/practice';
import {
  buildProfile,
  loadProfileInput,
  type ColorFilter,
  type PeriodFilter,
  type Profile,
  type ProfileFilter,
  type Moment,
  type ThemeStat,
} from '../../services/profile/profile';

const COLORS: ColorFilter[] = ['all', 'white', 'black'];
const PERIODS: PeriodFilter[] = ['all', 30, 100];

/** The filter lives in the address (?color=&period=), so the full details page gets it too. */
export function useProfileFilter() {
  const [params, setParams] = useSearchParams();
  const color = COLORS.find((c) => c === params.get('color')) ?? 'all';
  const period = PERIODS.find((p) => String(p) === params.get('period')) ?? 'all';
  const filter: ProfileFilter = { color, period };
  const set = (change: Partial<ProfileFilter>) => {
    const next = { ...filter, ...change };
    const out = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      if (v === 'all') out.delete(k);
      else out.set(k, String(v));
    }
    setParams(out, { replace: true });
  };
  return { filter, set, search: params.toString() };
}

/** The profile for this filter; undefined while the database is read. Updates with the data. */
export function useProfileData(filter: ProfileFilter): Profile | undefined {
  const input = useLiveQuery(() => loadProfileInput(), []);
  const { color, period } = filter;
  return useMemo(
    () => (input ? buildProfile(input, { color, period }) : undefined),
    [input, color, period],
  );
}

export const themeName = (t: Pick<ThemeStat, 'key'>) => `profile.theme.${t.key}` as StringKey;
export const missedName = (t: Pick<ThemeStat, 'key'>) => `profile.missed.${t.key}` as StringKey;

/** "Practice this": a session of the newest moments, in the exercise screen. */
export function usePractice() {
  const navigate = useNavigate();
  const [none, setNone] = useState(false);
  const start = (moments: Moment[]) => {
    setNone(false);
    void startPractice(moments).then((s) => {
      if (s) void navigate('/train/practice');
      else setNone(true);
    });
  };
  return { start, none };
}

/** "Found 21 of 28" for a strength, "missed 6 of 9" for a weakness. */
export function sentence(theme: ThemeStat, weak: boolean) {
  return weak
    ? t(`profile.missedOf.${theme.kind}`, { n: theme.total - theme.found, total: theme.total })
    : t(`profile.found.${theme.kind}`, { found: theme.found, total: theme.total });
}
