/**
 * Spaced repetition for training items (spec 4.4, A4.3) with ts-fsrs (ADR-0015).
 * Days only: no learning steps in minutes, because the review comes once a day. A miss comes
 * back tomorrow, a find with a hint soon, a clean find later and later.
 */
import { createEmptyCard, fsrs, Rating, State, type Card, type Grade } from 'ts-fsrs';
import type { ReviewResult, SrsState } from '../../model/types';

const scheduler = fsrs({ learning_steps: [], relearning_steps: [], enable_fuzz: false });

const GRADE: Record<Exclude<ReviewResult, 'skipped'>, Grade> = {
  correct: Rating.Good,
  hint: Rating.Hard,
  wrong: Rating.Again,
};

const STATE_NAME: Record<State, SrsState['state']> = {
  [State.New]: 'new',
  [State.Learning]: 'learning',
  [State.Review]: 'review',
  [State.Relearning]: 'relearning',
};
const STATE_OF = Object.fromEntries(
  Object.entries(STATE_NAME).map(([k, v]) => [v, Number(k) as State]),
) as Record<SrsState['state'], State>;

/** A new item: due now. */
export function newSrs(now: Date): SrsState {
  return fromCard(createEmptyCard(now));
}

function toCard(s: SrsState): Card {
  return {
    due: new Date(s.due),
    stability: s.stability,
    difficulty: s.difficulty,
    elapsed_days: 0,
    scheduled_days: s.scheduledDays ?? 0,
    learning_steps: s.learningSteps ?? 0,
    reps: s.reps,
    lapses: s.lapses,
    state: STATE_OF[s.state],
    last_review: s.lastReview ? new Date(s.lastReview) : undefined,
  };
}

function fromCard(c: Card): SrsState {
  return {
    due: c.due.toISOString(),
    stability: c.stability,
    difficulty: c.difficulty,
    reps: c.reps,
    lapses: c.lapses,
    state: STATE_NAME[c.state],
    scheduledDays: c.scheduled_days,
    learningSteps: c.learning_steps,
    ...(c.last_review ? { lastReview: c.last_review.toISOString() } : {}),
  };
}

const DAY_MS = 86_400_000;

/** Start of the next local day. */
export function tomorrow(now: Date): Date {
  const d = new Date(now);
  d.setHours(24, 0, 0, 0);
  return d;
}

/**
 * The item's next state after a result. A skip is not a grade: the item just comes back
 * tomorrow (lesson 24).
 */
export function schedule(s: SrsState, result: ReviewResult, now: Date): SrsState {
  if (result === 'skipped') return { ...s, due: tomorrow(now).toISOString() };
  const next = scheduler.next(toCard(s), now, GRADE[result]).card;
  if (result === 'wrong') {
    // Always tomorrow, as the app promises: after a few good finds FSRS would wait 2–5 days.
    next.scheduled_days = 1;
    next.due = new Date(now.getTime() + DAY_MS);
  }
  return fromCard(next);
}
