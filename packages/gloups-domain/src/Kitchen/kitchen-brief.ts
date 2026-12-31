import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import { pipe } from 'effect/Function';
import * as Order from 'effect/Order';

import { Account } from '../Account/Account.aggregate.ts';
import type { PlanSlot } from '../Ai/PlanWriter.ts';
import { Body } from '../Body/Body.aggregate.ts';
import type { BodyState } from '../Body/Body.state.ts';
import { Day } from '../Day/Day.aggregate.ts';
import { dayOf } from '../Day/Day.id.ts';
import { MonthBook } from '../Journal/MonthBook.view.ts';
import { readDays } from '../Journal/read-days.ts';
import { weekIdOf } from '../Journal/Week.id.ts';
import { WeekPlan } from '../Journal/WeekPlan.view.ts';
import type { PersonId } from '../Person.id.ts';
import type { DayBudget } from '../rules/batch.ts';
import { timeZoneOf } from '../rules/body.ts';
import { addDays, dayKey, mondayOf } from '../rules/calendar.ts';
import { daySummary } from '../rules/day.ts';
import { MIN_KCAL, slotTarget } from '../rules/slot-target.ts';
import type { Slot } from './CookingSession.ts';

const RECENT_DAYS = 14;
const AHEAD_DAYS = 7;
/** Enough to steer away from a rut, short enough to stay a list and not a menu. */
const MAX_TITLES = 25;

interface Asked {
  readonly person: PersonId;
  readonly now: number;
}

function latestFirst<Dated extends { readonly date: string }>(days: readonly Dated[]): Dated[] {
  return Arr.sort(
    days,
    Order.mapInput(Order.flip(Order.String), (day: Dated) => day.date),
  );
}

/**
 * Reads what a writer has to know of the person it cooks for. Nothing checks
 * these reads: the person is the owner of the run.
 */
export const makeKitchenBrief = Effect.gen(function* () {
  const accounts = yield* Account;
  const bodies = yield* Body;
  const days = yield* Day;
  const books = yield* MonthBook;
  const weeks = yield* WeekPlan;

  /** The dishes planned or eaten lately, the latest first: what not to serve again. */
  const recentTitles = Effect.fn('recentTitles')(function* ({ now, person }: Asked) {
    const { profile } = yield* bodies.get(person);
    const today = dayKey(now, timeZoneOf({ profile }));
    const from = addDays(today, -RECENT_DAYS);
    const to = addDays(today, AHEAD_DAYS);
    const mondays = pipe(
      Arr.makeBy(RECENT_DAYS + AHEAD_DAYS + 1, (offset) => mondayOf(addDays(from, offset))),
      Arr.dedupe,
    );
    const [eaten, plans] = yield* Effect.all(
      [
        readDays(books, { person, from, to: today }),
        Effect.forEach(mondays, (monday) => weeks.get(weekIdOf(person, monday)).pipe(Effect.orDie), {
          concurrency: 'unbounded',
        }),
      ],
      { concurrency: 'unbounded' },
    );
    const planned = Arr.filter(
      Arr.flatMap(Arr.getSomes(plans), (week) => week.days),
      ({ date }) => date >= from && date <= to,
    );
    const titles = [
      ...Arr.flatMap(latestFirst(planned), (day) => Arr.map(day.plans, (plan) => plan.title)),
      ...Arr.flatMap(latestFirst(eaten), (day) => Arr.map(day.meals, (meal) => meal.title)),
    ];
    return Arr.take(Arr.dedupe(titles), MAX_TITLES);
  });

  /** A day as its owner would see it now. */
  const readSummary = Effect.fn('readSummary')(function* (
    date: string,
    { body, now, person }: Asked & { readonly body: BodyState },
  ) {
    const day = yield* days.get(dayOf(person, date));
    return daySummary({ date, day, body, now });
  });

  return {
    /** What every brief says of the person. */
    ofPerson: Effect.fn('ofPerson')(function* (asked: Asked) {
      const [account, recent] = yield* Effect.all([accounts.get(asked.person), recentTitles(asked)], {
        concurrency: 'unbounded',
      });
      return { kitchen: account.kitchen, recentTitles: recent };
    }),

    /** The moments that have room for a meal, each with what its meal should bring. */
    openSlots: Effect.fn('openSlots')(function* ({ slots, ...asked }: Asked & { readonly slots: readonly Slot[] }) {
      const dates = Arr.dedupe(Arr.map(slots, (slot) => slot.date));
      const body = yield* bodies.get(asked.person);
      const summaries = yield* Effect.forEach(dates, (date) => readSummary(date, { ...asked, body }), {
        concurrency: 'unbounded',
      });
      const targets = Arr.flatMap(Arr.zip(dates, summaries), ([date, summary]) => {
        const together = Arr.map(
          Arr.filter(slots, (slot) => slot.date === date),
          (slot) => slot.mealType,
        );
        return Arr.map(together, (mealType): PlanSlot => {
          const target = slotTarget({
            summary,
            date,
            mealType,
            now: asked.now,
            timeZone: timeZoneOf(body),
            skipped: body.profile?.skippedMoments ?? [],
            planning: together,
          });
          return { date, mealType, target };
        });
      });
      return Arr.filter(targets, ({ target }) => target.kcal >= MIN_KCAL);
    }),

    /** An ordinary day's budget, and the moments the person usually goes without. */
    ordinaryDay: Effect.fn('ordinaryDay')(function* ({ now, person }: Asked) {
      const body = yield* bodies.get(person);
      const summary = yield* readSummary(dayKey(now, timeZoneOf(body)), { person, now, body });
      const budget: DayBudget = {
        baseKcal: summary.baseBudgetKcal,
        proteinG: summary.protein.targetG,
        carbG: summary.carb.targetG,
        fatG: summary.fat.targetG,
        fiberG: summary.fiber.targetG,
      };
      return { budget, skipped: body.profile?.skippedMoments ?? [] };
    }),
  };
});
