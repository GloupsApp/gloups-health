import { beforeEach, describe, expect, it } from 'bun:test';
import { mealSchema, parse, type Meal } from '@gloups/contracts';
import { DateTime, Effect, Layer } from 'effect';
import { UserId } from '../../shared/domain/user-id';
import type { DayProfile, HistoryProfile } from '../domain/day';
import { DayNeighbours } from './day-neighbours';
import { DayRecords } from './day-records';
import { Days } from './days';

const user = UserId.make('user-1');
const now = DateTime.toDateUtc(DateTime.makeUnsafe(Date.UTC(2026, 8, 16, 21)));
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
  skippedMoments: null,
};

let reviews: number;
let pendingReads: number;
let weightReads: number;
let hunger: number | undefined;
let skipped: string[];
let dayMeals: Meal[];
let savedHunger: { date: Date; level: number }[];
let history: HistoryProfile | undefined;

const memory = Layer.merge(
  Layer.succeed(
    DayRecords,
    DayRecords.of({
      profile: () => Effect.sync(() => ({ ...profile, skippedMoments: skipped })),
      currentAdjust: () => Effect.succeed(0),
      adjustments: () => Effect.succeed([]),
      weightBefore: () =>
        Effect.sync(() => {
          weightReads += 1;
          return 70;
        }),
      day: () => Effect.sync(() => ({ readings: [], meals: dayMeals, hunger, fasted: [] })),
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
  Effect.service(Days).pipe(Effect.flatMap(use), Effect.provide(Days.layer.pipe(Layer.provide(memory))));

beforeEach(() => {
  skipped = [];
  dayMeals = [];
  reviews = 0;
  pendingReads = 0;
  weightReads = 0;
  hunger = undefined;
  savedHunger = [];
  history = undefined;
});

describe('Days.getDay', () => {
  it('lets the review run when today is read', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* run((days) => days.getDay(user, '2026-09-16', now));

        expect(reviews).toBe(1);
        expect(pendingReads).toBe(1);
      }),
    ));

  it('never moves anything when reading back through the journal', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* run((days) => days.getDay(user, '2026-09-10', now));

        expect(reviews).toBe(0);
        expect(pendingReads).toBe(0);
      }),
    ));

  it('reads a past day with the body it had', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* run((days) => days.getDay(user, '2026-09-10', now));

        expect(weightReads).toBe(1);
      }),
    ));

  it('reads a day to come with today’s body', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* run((days) => days.getDay(user, '2026-09-20', now));

        expect(weightReads).toBe(0);
      }),
    ));

  it('asks about hunger in the evening, once', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const evening = yield* run((days) => days.getDay(user, '2026-09-16', now));
        expect(evening.asksHunger).toBe(true);

        hunger = 1;
        const answered = yield* run((days) => days.getDay(user, '2026-09-16', now));

        expect(answered.asksHunger).toBe(false);
        expect(answered.hunger).toBe('hungry');
      }),
    ));

  it('does not ask before the evening, or about another day', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const morning = DateTime.toDateUtc(DateTime.makeUnsafe(Date.UTC(2026, 8, 16, 7)));

        const early = yield* run((days) => days.getDay(user, '2026-09-16', morning));
        expect(early.asksHunger).toBe(false);
        const past = yield* run((days) => days.getDay(user, '2026-09-10', now));
        expect(past.asksHunger).toBe(false);
      }),
    ));

  describe('once the last meal is in', () => {
    // Paris in September is UTC+2.
    const at = (hour: number) => DateTime.toDateUtc(DateTime.makeUnsafe(Date.UTC(2026, 8, 16, hour - 2)));
    const asks = (when: Date) =>
      run((days) => days.getDay(user, '2026-09-16', when)).pipe(Effect.map((day) => day.asksHunger));
    const eaten = (mealType: Meal['mealType'], status: Meal['status'] = 'analyzed') =>
      parse(mealSchema, {
        id: `meal-${mealType}`,
        eatenAt: '2026-09-16T10:00:00.000Z',
        mealType,
        source: 'text',
        status,
        title: 'Repas',
        totalKcal: 600,
        kcalLow: 500,
        kcalHigh: 700,
        proteinG: 30,
        carbG: 60,
        fatG: 20,
        items: [],
      });

    it('waits for dinner, then asks', () =>
      Effect.runPromise(
        Effect.gen(function* () {
          dayMeals = [eaten('lunch')];
          const at20 = yield* asks(at(20));
          expect(at20).toBe(false);

          dayMeals = [eaten('lunch'), eaten('dinner')];
          const afterDinner = yield* asks(at(20));
          expect(afterDinner).toBe(true);
        }),
      ));

    it('does not count a dinner that failed', () =>
      Effect.runPromise(
        Effect.gen(function* () {
          dayMeals = [eaten('dinner', 'failed')];
          const at20 = yield* asks(at(20));
          expect(at20).toBe(false);
        }),
      ));

    it('asks after lunch when dinner is usually skipped', () =>
      Effect.runPromise(
        Effect.gen(function* () {
          skipped = ['dinner'];
          const at12 = yield* asks(at(12));
          expect(at12).toBe(false);

          dayMeals = [eaten('lunch')];
          const at13 = yield* asks(at(13));
          expect(at13).toBe(true);
        }),
      ));

    it('asks late in the evening even with nothing noted', () =>
      Effect.runPromise(
        Effect.gen(function* () {
          const lateEvening = DateTime.toDateUtc(DateTime.makeUnsafe(Date.UTC(2026, 8, 16, 18, 59)));
          const beforeSeven = yield* asks(lateEvening);
          expect(beforeSeven).toBe(false);
          const at21 = yield* asks(at(21));
          expect(at21).toBe(true);
        }),
      ));
  });
});

describe('Days.setHunger', () => {
  it('keeps the word as its stored number', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* run((days) => days.setHunger(user, 'veryHungry'));

        expect(savedHunger[0]?.level).toBe(2);
      }),
    ));
});

describe('Days.history', () => {
  it('has no objectives without a profile', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const page = yield* run((days) => days.history(user, { limit: 30 }));

        expect(page).toEqual({ meals: [], nextBefore: null, objectives: {} });
      }),
    ));
});
