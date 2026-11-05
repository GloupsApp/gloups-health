import { beforeEach, describe, expect, it } from 'bun:test';
import { Effect, Layer } from 'effect';
import { UserId } from '../../shared/domain/user-id';
import type { ReviewAccount, ReviewOutcome, ReviewProfile } from '../domain/budget-review';
import { AdjustmentNotFound } from '../domain/errors';
import { BudgetReviews } from './budget-reviews';
import { Objective } from './objective';

const DAY = 86_400_000;
const user = UserId.make('user-1');
const now = new Date(Date.UTC(2026, 8, 30, 12));

let account: ReviewAccount;
let profile: ReviewProfile | undefined;
let move: { id: string; deltaKcal: number } | undefined;
let undone: boolean;
let windowReads: number;
let finished: ReviewOutcome[];

const memory = Layer.succeed(
  BudgetReviews,
  BudgetReviews.of({
    pending: () => Effect.succeed(null),
    acknowledge: () => Effect.void,
    latestMove: () => Effect.sync(() => move),
    undo: () => Effect.sync(() => undone),
    account: () => Effect.sync(() => account),
    profile: () => Effect.sync(() => profile),
    window: () =>
      Effect.sync(() => {
        windowReads += 1;
        return { weights: [], meals: [], evenings: [], fasts: [], activity: [] };
      }),
    finish: (_, __, outcome) =>
      Effect.sync(() => {
        finished.push(outcome);
        return false;
      }),
  }),
);

const run = <A, E>(use: (objective: Objective['Service']) => Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.service(Objective).pipe(
      Effect.flatMap(use),
      Effect.provide(Objective.layer.pipe(Layer.provide(memory))),
    ),
  );

beforeEach(() => {
  account = { createdAt: new Date(now.getTime() - 120 * DAY), reviewAfter: now, budgetAdjustKcal: 0 };
  profile = {
    sex: 'female',
    weightKg: 75,
    heightCm: 168,
    birthYear: 1990,
    activityLevel: 'light',
    goal: 'lose',
    rateKgPerWeek: 0.5,
    timeZone: 'Europe/Paris',
    skippedMoments: [],
  };
  move = { id: 'move-1', deltaKcal: -150 };
  undone = true;
  windowReads = 0;
  finished = [];
});

describe('Objective.review', () => {
  it('stops at one query until the review is due', async () => {
    account = { ...account, reviewAfter: new Date(now.getTime() + DAY) };
    await run((objective) => objective.review(user, now));

    expect(windowReads).toBe(0);
    expect(finished).toEqual([]);
  });

  it('looks again tomorrow when there is no profile to judge', async () => {
    profile = undefined;
    await run((objective) => objective.review(user, now));

    expect(finished).toEqual([{ reviewAfter: new Date(now.getTime() + DAY) }]);
  });

  it('keeps the outcome of a review that is due', async () => {
    await run((objective) => objective.review(user, now));

    expect(finished).toHaveLength(1);
  });
});

describe('Objective.undo', () => {
  it('refuses when nothing can be taken back', async () => {
    move = undefined;

    expect(await run((objective) => Effect.flip(objective.undo(user)))).toBeInstanceOf(AdjustmentNotFound);
  });

  it('refuses when another request took it back first', async () => {
    undone = false;

    expect(await run((objective) => Effect.flip(objective.undo(user)))).toBeInstanceOf(AdjustmentNotFound);
  });

  it('puts the calories back', async () => {
    await run((objective) => objective.undo(user));
  });
});
