import { Story } from '@alchemy.run/domain/Story';
import { describe, it } from '@effect/vitest';
import * as Arr from 'effect/Array';

import { Body } from '../src/Body/Body.aggregate.ts';
import { unknownBody } from '../src/Body/Body.state.ts';
import { BudgetReviewed } from '../src/Body/ReviewBudget.command.ts';
import { ProfileSaved } from '../src/Body/SaveProfile.command.ts';
import { HealthSynced, SyncHealth } from '../src/Body/SyncHealth.command.ts';
import { WeighedIn, WeighIn } from '../src/Body/WeighIn.command.ts';
import { Day } from '../src/Day/Day.aggregate.ts';
import { dayOf } from '../src/Day/Day.id.ts';
import { LogMeal, MealLogged } from '../src/Day/LogMeal.command.ts';
import { newMeal } from '../src/Day/Meal.ts';
import { FastNoted } from '../src/Day/NoteFast.command.ts';
import { HungerNoted } from '../src/Day/NoteHunger.command.ts';
import type { Verdict } from '../src/rules/body.ts';
import { DAY_MS, dayKey } from '../src/rules/calendar.ts';
import type { Profile } from '../src/rules/profile.ts';
import { asSam, food, sam } from './Day.fixtures.ts';
import { eaten, story } from './Journal.fixtures.ts';

const body = Body.ref(sam);
/** The window goes back over February, into a third month. */
const now = Date.UTC(2026, 2, 1, 8);
const profile: Profile = {
  sex: 'female',
  birthYear: 1990,
  heightCm: 168,
  weightKg: 75,
  activityLevel: 'light',
  goal: 'lose',
  rateKgPerWeek: 0.25,
  targetWeightKg: 68,
  timeZone: 'Europe/Paris',
  expecting: false,
  skippedMoments: [],
};
const dish = food({ name: 'Rice', kcal: 1200 });
/** Too little for the day it is logged on to count as whole. */
const toast = food({ name: 'Toast', kcal: 150 });

/** Two meals and a fast on each of the last thirty-three days, on this clock, and a scale going up. */
const weeks = (timeZone: string, at: number) => {
  const instants = Arr.makeBy(33, (back) => at - (back + 1) * DAY_MS);
  const days = Arr.map(instants, (eatenAt, back) =>
    Story.given(
      Day.ref(dayOf(sam, dayKey(eatenAt, timeZone))),
      ...eaten(
        { id: `l-${back}`, eatenAt, mealType: 'lunch', foods: [dish] },
        { id: `d-${back}`, eatenAt, mealType: 'dinner', foods: [dish] },
      ),
      FastNoted.make({ mealType: 'breakfast', fasted: true }),
      HungerNoted.make({ level: back < 3 ? 'hungry' : 'ok' }),
    ),
  );
  const weights = Arr.map(instants, (weighedAt, back) => ({ at: weighedAt, kg: 75 - (0.75 * back) / 7 }));
  return { days, weights };
};

/** Someone who started this long ago, with a journal that says plenty. */
const known = ({ at = now, startedDaysAgo = 120, timeZone = 'Europe/Paris' } = {}) => {
  const { days, weights } = weeks(timeZone, at);
  return [
    Story.clock(at - startedDaysAgo * DAY_MS),
    Story.given(body, ProfileSaved.make({ profile: { ...profile, timeZone } }), HealthSynced.make({ weights, activity: [] })),
    ...days,
    Story.clock(at),
    asSam,
  ] as const;
};

/** What the scale says of a window read whole: it goes up, on 2400 kcal a day. */
const said = ({ at = now, ...read }: { readonly at?: number } & Partial<Verdict> = {}) =>
  BudgetReviewed.make({
    reviewAfter: at + 14 * DAY_MS,
    adjustKcal: -200,
    verdict: {
      verdict: 'adjusted',
      deltaKcal: -200,
      budgetKcal: 1531,
      observedKgPerWeek: 0.75,
      askedKgPerWeek: -0.25,
      daysLogged: 28,
      weighIns: 28,
      hungryDays: 3,
      ...read,
    },
  });

const log = (mealId: string, at: number, timeZone = 'UTC') => {
  const today = dayOf(sam, dayKey(at, timeZone));
  const meal = { eatenAt: at, mealType: 'breakfast', source: 'manual', title: 'Toast', spread: 0, photos: [] } as const;
  return [
    Story.when(LogMeal.make({ day: today, mealId, ...meal, items: [toast] })),
    Story.then(
      Day.ref(today),
      MealLogged.make({ meal: newMeal({ ...meal, id: mealId, model: null, scale: null, foods: [toast] }) }),
    ),
  ] as const;
};
const weigh = (at: number, kg: number) => Story.when(WeighIn.make({ person: sam, at, kg }));

describe('ReviewingBudget', () => {
  it.effect('has the budget reviewed on four weeks of days, across months, when a meal is logged, and once', () =>
    story(
      ...known(),
      ...log('m-1', now),
      Story.then(body, said()),
      ...log('m-2', now + 60_000),
      weigh(now, 75),
      Story.then(body, WeighedIn.make({ at: now, kg: 75 })),
    ),
  );

  it.effect('has it reviewed when a weight comes in, typed or synced, with that weight', () =>
    story(
      ...known(),
      Story.when(SyncHealth.make({ person: sam, weights: [{ at: now, kg: 75.1 }], activity: [] })),
      Story.then(
        body,
        HealthSynced.make({ weights: [{ at: now, kg: 75.1 }], activity: [] }),
        said({ weighIns: 29, budgetKcal: 1533 }),
      ),
      Story.clock(now + 13 * DAY_MS),
      weigh(now + 13 * DAY_MS, 75),
      Story.then(body, WeighedIn.make({ at: now + 13 * DAY_MS, kg: 75 })),
    ),
  );

  it.effect('looks again a fortnight after a verdict, and not a day before', () =>
    story(
      ...known(),
      weigh(now, 75),
      Story.then(body, WeighedIn.make({ at: now, kg: 75 }), said({ weighIns: 29, observedKgPerWeek: 0.74 })),
      Story.clock(now + 14 * DAY_MS - 1),
      ...log('m-1', now + 14 * DAY_MS - 1),
      Story.then(body),
      Story.clock(now + 14 * DAY_MS),
      ...log('m-2', now + 14 * DAY_MS),
      // The fortnight since was not logged: nothing to say, and tomorrow is another day.
      Story.then(body, BudgetReviewed.make({ reviewAfter: now + 15 * DAY_MS, verdict: null, adjustKcal: -200 })),
    ),
  );

  it.effect('waits for the settling week and a full window after the start', () =>
    story(
      ...known({ startedDaysAgo: 34 }),
      ...log('m-1', now),
      Story.then(body),
      Story.clock(now + DAY_MS),
      ...log('m-2', now + DAY_MS),
      Story.then(body, said({ at: now + DAY_MS, daysLogged: 27, weighIns: 27 })),
    ),
  );

  for (const timeZone of ['Pacific/Pago_Pago', 'Pacific/Kiritimati']) {
    it.effect(`reads the whole window of someone in ${timeZone}`, () =>
      story(...known({ timeZone }), ...log('m-1', now), Story.then(body, said())),
    );
  }

  it.effect('counts the day someone east of UTC is already in, which has not begun by UTC', () => {
    const at = Date.UTC(2026, 2, 1, 12);
    const timeZone = 'Pacific/Kiritimati';
    const today = Day.ref(dayOf(sam, '2026-03-02'));
    return story(
      ...known({ at, timeZone }),
      Story.given(
        today,
        ...eaten(
          { id: 'l-today', eatenAt: at, mealType: 'lunch', foods: [dish] },
          { id: 'd-today', eatenAt: at, mealType: 'dinner', foods: [dish] },
        ),
        HungerNoted.make({ level: 'hungry' }),
      ),
      ...log('m-1', at, timeZone),
      Story.then(body, said({ at, daysLogged: 29, hungryDays: 4 })),
    );
  });

  it.effect('leaves alone someone whose body is not known yet', () =>
    story(Story.clock(now), asSam, ...log('m-1', now), Story.then(body), Story.state(body, unknownBody)),
  );
});
