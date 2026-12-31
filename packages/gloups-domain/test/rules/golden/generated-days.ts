import * as Arr from 'effect/Array';

import type { BodyFacts, Review } from '../../../src/rules/body.ts';
import { addDays, DAY_MS, dayKey, dayWindow } from '../../../src/rules/calendar.ts';
import type { DayFacts } from '../../../src/rules/day.ts';
import { declared, type Meal, type MealType } from '../../../src/rules/meal.ts';
import { planOf } from '../../../src/rules/planned.ts';

/*
 * Two hundred synthetic days, the same at every run: `days.json` holds what the
 * day screen showed for each before the rebuild. Changing anything here makes
 * that file meaningless.
 */

export interface GeneratedDay {
  readonly date: string;
  readonly day: DayFacts;
  readonly body: BodyFacts;
  readonly now: number;
}

const MOMENTS: readonly MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];
const ZONES = ['Europe/Paris', 'America/New_York', 'Asia/Kolkata', 'America/Santiago', 'Pacific/Auckland'];

/** A small generator of numbers from 0 to 1, always the same for one seed. */
function numbersFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** In another order, on numbers of its own: the rest of the day draws the ones it always drew. */
function shuffled<A>(values: readonly A[], seed: number): A[] {
  const next = numbersFrom(-seed);
  return Arr.map(
    Arr.map(values, (value) => ({ value, place: next() })).sort((left, right) => left.place - right.place),
    ({ value }) => value,
  );
}

function generate(seed: number): GeneratedDay {
  const next = numbersFrom(seed);
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const tenth = (max: number) => int(0, max * 10) / 10;
  const chance = (share: number) => next() < share;
  const pick = <A>(values: Arr.NonEmptyReadonlyArray<A> | readonly A[], otherwise: A): A =>
    values[int(0, values.length - 1)] ?? otherwise;
  const times = <A>(count: number, make: (index: number) => A): A[] => Array.from({ length: count }, (_, at) => make(at));
  const some = (share: number) => Arr.filter(MOMENTS.slice(0, 3), () => chance(share));

  const timeZone = pick(ZONES, 'Europe/Paris');
  const now = Date.UTC(2026, int(0, 11), int(1, 28), int(0, 23), int(0, 59));
  const today = dayKey(now, timeZone);
  const date = addDays(today, chance(0.5) ? 0 : int(-60, 3));
  const { start, end } = dayWindow(date, timeZone);

  const meal = (index: number): Meal => ({
    id: `meal-${index}`,
    eatenAt: int(start, end),
    mealType: pick(MOMENTS, 'snack'),
    source: 'text',
    title: `Repas ${index}`,
    model: null,
    spread: int(0, 60) / 100,
    scale: null,
    scaleFactor: 1,
    eatenShare: 1,
    photos: chance(0.3) ? [`sam/meal-${index}/0.jpg`] : [],
    items: times(int(1, 5), (at) => ({
      id: `meal-${index}.${at}`,
      ...declared({
        name: `Aliment ${at}`,
        hidden: chance(0.1),
        portion: {
          quantity: int(1, 300),
          unit: 'g',
          grams: chance(0.8) ? int(1, 300) : null,
          kcal: int(0, 700),
          proteinG: tenth(40),
          carbG: tenth(80),
          fatG: tenth(40),
          fiberG: tenth(12),
          alcoholG: chance(0.1) ? tenth(20) : 0,
        },
      }),
    })),
  });

  const review = (index: number): Review => {
    const at = now - (index + 1) * 14 * DAY_MS + int(0, DAY_MS);
    return {
      at,
      deltaKcal: pick([-200, -150, 0, 150, 175], 0),
      budgetKcal: int(1500, 2600),
      observedKgPerWeek: int(-100, 100) / 100,
      askedKgPerWeek: -0.5,
      daysLogged: int(21, 28),
      weighIns: int(10, 28),
      hungryDays: int(0, 10),
      verdict: 'adjusted',
      acknowledged: chance(0.5),
      undoneAt: chance(0.2) ? at + int(0, 10 * DAY_MS) : null,
    };
  };

  const goal = pick(['lose', 'maintain', 'gain'] as const, 'lose');
  const weighIns = times(int(0, 30), (back) => ({
    at: now - back * 3 * DAY_MS - int(0, DAY_MS),
    kg: 55 + tenth(50),
  }));
  const wears = next();

  return {
    date,
    now,
    day: {
      meals: times(int(0, 5), meal),
      reading: [],
      plans: shuffled(
        Arr.map(some(0.4), (mealType) => ({
          mealType,
          ...planOf({ title: `Plan ${mealType}`, totalKcal: int(200, 900), doneMealId: chance(0.3) ? 'meal-0' : null }),
        })),
        seed,
      ),
      hunger: chance(0.3) ? pick(['ok', 'hungry', 'veryHungry'] as const, 'ok') : null,
      fasted: some(0.1),
    },
    body: {
      startedAt: now - 200 * DAY_MS,
      profile: chance(0.08)
        ? null
        : {
            sex: pick(['male', 'female'] as const, 'female'),
            birthYear: int(1945, 2007),
            heightCm: int(150, 200),
            weightKg: weighIns[0]?.kg ?? 70,
            activityLevel: pick(['sedentary', 'light', 'moderate', 'active', 'athlete'] as const, 'light'),
            goal,
            rateKgPerWeek: goal === 'maintain' ? 0 : int(1, 4) / 4,
            targetWeightKg: goal === 'maintain' || chance(0.3) ? null : 50 + tenth(40),
            timeZone,
            expecting: false,
            skippedMoments: some(0.15),
          },
      weighIns,
      activity: Arr.filter(
        times(80, (back) => ({
          date: addDays(today, 2 - back),
          activeKcal: chance(0.1) ? int(0, 30) : int(200, 1100),
          steps: int(0, 20_000),
        })),
        () => chance(wears),
      ),
      adjustKcal: pick([-300, -150, 0, 0, 175], 0),
      reviewAfter: null,
      reviews: times(int(0, 5), review),
    },
  };
}

export const generatedDays: readonly GeneratedDay[] = Array.from({ length: 200 }, (_, index) => generate(index + 1));
