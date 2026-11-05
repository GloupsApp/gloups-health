import { beforeEach, describe, expect, it } from 'bun:test';
import { Effect, Layer } from 'effect';
import { UserId } from '../../shared/domain/user-id';
import type { DayProfile, HistoryProfile } from '../domain/day';
import { DayNeighbours } from './day-neighbours';
import { DayRecords } from './day-records';
import { Days } from './days';

const user = UserId.make('user-1');
const now = new Date(Date.UTC(2026, 8, 16, 21));
const profile: DayProfile = {
  sex: 'female',
  birthYear: 1990,
  heightCm: 168,
  weightKg: 75,
  activityLevel: 'light',
  goal: 'lose',
  rateKgPerWeek: 0.25,
  targetWeightKg: 70,
  timeZone: 'Europe/Paris',
};

let reviews: number;
let pendingReads: number;
let weightReads: number;
let hunger: number | undefined;
let savedHunger: { date: Date; level: number }[];
let history: HistoryProfile | undefined;

const memory = Layer.merge(
  Layer.succeed(
    DayRecords,
    DayRecords.of({
      profile: () => Effect.succeed(profile),
      currentAdjust: () => Effect.succeed(0),
      adjustments: () => Effect.succeed([]),
      weightBefore: () =>
        Effect.sync(() => {
          weightReads += 1;
          return 70;
        }),
      day: () => Effect.sync(() => ({ readings: [], meals: [], hunger, fasted: [] })),
      page: () => Effect.succeed({ meals: [], nextBefore: null }),
      historyProfile: () => Effect.sync(() => history),
      historyRecord: () => Effect.die('unused'),
      saveHunger: (_, date, level) =>
        Effect.sync(() => {
          savedHunger.push({ date, level });
        }),
      setFasted: () => Effect.void,
    }),
  ),
  Layer.succeed(
    DayNeighbours,
    DayNeighbours.of({
      review: () =>
        Effect.sync(() => {
          reviews += 1;
        }),
      pendingAdjustment: () =>
        Effect.sync(() => {
          pendingReads += 1;
          return null;
        }),
      planned: () => Effect.succeed([]),
    }),
  ),
);

const run = <A, E>(use: (days: Days['Service']) => Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.service(Days).pipe(
      Effect.flatMap(use),
      Effect.provide(Days.layer.pipe(Layer.provide(memory))),
    ),
  );

beforeEach(() => {
  reviews = 0;
  pendingReads = 0;
  weightReads = 0;
  hunger = undefined;
  savedHunger = [];
  history = undefined;
});

describe('Days.getDay', () => {
  it('lets the review run when today is read', async () => {
    await run((days) => days.getDay(user, '2026-09-16', now));

    expect(reviews).toBe(1);
    expect(pendingReads).toBe(1);
  });

  it('never moves anything when reading back through the journal', async () => {
    await run((days) => days.getDay(user, '2026-09-10', now));

    expect(reviews).toBe(0);
    expect(pendingReads).toBe(0);
  });

  it('reads a past day with the body it had', async () => {
    await run((days) => days.getDay(user, '2026-09-10', now));

    expect(weightReads).toBe(1);
  });

  it('reads a day to come with today’s body', async () => {
    await run((days) => days.getDay(user, '2026-09-20', now));

    expect(weightReads).toBe(0);
  });

  it('asks about hunger in the evening, once', async () => {
    expect((await run((days) => days.getDay(user, '2026-09-16', now))).asksHunger).toBe(true);

    hunger = 1;
    const answered = await run((days) => days.getDay(user, '2026-09-16', now));

    expect(answered.asksHunger).toBe(false);
    expect(answered.hunger).toBe('hungry');
  });

  it('does not ask before the evening, or about another day', async () => {
    const morning = new Date(Date.UTC(2026, 8, 16, 7));

    expect((await run((days) => days.getDay(user, '2026-09-16', morning))).asksHunger).toBe(false);
    expect((await run((days) => days.getDay(user, '2026-09-10', now))).asksHunger).toBe(false);
  });
});

describe('Days.setHunger', () => {
  it('keeps the word as its stored number', async () => {
    await run((days) => days.setHunger(user, 'veryHungry'));

    expect(savedHunger[0]?.level).toBe(2);
  });
});

describe('Days.history', () => {
  it('has no objectives without a profile', async () => {
    const page = await run((days) => days.history(user, { limit: 30 }));

    expect(page).toEqual({ meals: [], nextBefore: null, objectives: {} });
  });
});
