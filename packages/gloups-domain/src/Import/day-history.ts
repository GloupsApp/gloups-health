import * as Arr from 'effect/Array';
import * as Rec from 'effect/Record';

import type { Day } from '../Day/Day.aggregate.ts';
import { type DayId, dayOf } from '../Day/Day.id.ts';
import { MealLogged } from '../Day/LogMeal.command.ts';
import { type DayMeal, newMeal, saidOf } from '../Day/Meal.ts';
import { FastNoted } from '../Day/NoteFast.command.ts';
import { HungerNoted } from '../Day/NoteHunger.command.ts';
import { MealPlanned } from '../Day/PlanMeal.command.ts';
import { MealCorrected } from '../Day/RecordEstimate.command.ts';
import { MealRemoved } from '../Day/RemoveMeal.command.ts';
import { MealItemResized } from '../Day/ResizeMealItem.command.ts';
import type { Food, MealSource } from '../rules/meal.ts';
import { dayAt, mealsOf } from './meals.ts';
import type { Person } from './PersonRows.ts';
import { type History, inTime, type Told } from './told.ts';

type DayEvent = Told<History<'Day', typeof Day, DayId>['events'][number]['event']>;

interface OnDay {
  readonly day: DayId;
  readonly told: readonly DayEvent[];
}

const nothing = { quantity: 1, unit: '', grams: null, kcal: 0, proteinG: 0, carbG: 0, fatG: 0, fiberG: 0, alcoholG: 0 };

const unnamed: Food = { name: '', hidden: false, confidence: 1, alternatives: [], portion: nothing };

interface Gone {
  readonly id: string;
  readonly at: number;
  readonly title: string;
  readonly source?: MealSource;
  readonly food?: Food;
}

/**
 * What a person taught the estimates outlives the meal it was said of, and so
 * does what the coach logged for them. Such a meal is logged with what is still
 * known of it, then removed. It was eaten in 1970, so that it never takes the
 * place of one still there among the latest meals.
 */
function goneMeal({ at, food = unnamed, id, source = 'text', title }: Gone, taught: (meal: DayMeal) => DayEvent[]) {
  const meal = newMeal({
    id,
    eatenAt: 0,
    mealType: 'snack',
    source,
    title,
    model: null,
    spread: 0,
    scale: null,
    photos: [],
    foods: [food],
  });
  return [
    { event: MealLogged.make({ meal }), at },
    ...taught(meal),
    { event: MealRemoved.make({ mealId: id, photos: [], unread: [] }), at },
  ];
}

/** The meal as it is, with what the person said of it: the figures already follow. */
function corrected({ at, meal, words }: { readonly meal: DayMeal; readonly words: string; readonly at: number }) {
  const { id: mealId, items, mealType, nextLine, spread, title } = meal;
  return {
    event: MealCorrected.make({ mealId, readingId: null, words, title, mealType, spread, items, nextLine }),
    at,
  };
}

/** The meals, and the corrections of those still there. */
function mealsTold(person: Person): OnDay[] {
  const day = dayAt(person);
  const said = Arr.groupBy(person.correction, ({ mealId }) => mealId ?? '');
  return Arr.map(mealsOf(person), ({ loggedAt, meal }) => ({
    day: day(meal.eatenAt),
    told: [
      { event: MealLogged.make({ meal }), at: loggedAt },
      ...Arr.map(said[meal.id] ?? [], ({ createdAt, text: words }) =>
        corrected({ meal, words, at: Math.max(loggedAt, createdAt) }),
      ),
    ],
  }));
}

/** The meals that are gone and still count for something. */
function goneTold(person: Person): OnDay[] {
  const day = dayAt(person);
  const there = new Set(Arr.map(person.meal, ({ id }) => id));
  return [
    ...Arr.flatMap(person.correction, ({ createdAt: at, id, mealId, text: words }) =>
      mealId !== null && there.has(mealId)
        ? []
        : [
            {
              day: day(at),
              told: goneMeal({ id: mealId ?? id, at, title: '' }, (meal) => [corrected({ meal, words, at })]),
            },
          ],
    ),
    // The old server kept no trace of the meal a portion was put right on.
    ...Arr.map(person.portionFix, ({ createdAt: at, id, name, realKcal, realQuantity, saidKcal, saidQuantity, source, unit }) => {
      const portion = { ...nothing, unit, quantity: saidQuantity, kcal: saidKcal };
      const food: Food = { ...unnamed, name, portion };
      return {
        day: day(at),
        told: goneMeal({ id, at, title: name, source, food }, ({ id: mealId, items }) =>
          Arr.map(items, (line) => ({
            event: MealItemResized.make({
              mealId,
              itemId: line.id,
              item: { ...line, portion: { ...portion, quantity: realQuantity, kcal: realKcal } },
              said: saidOf(food),
              choice: false,
            }),
            at,
          })),
        ),
      };
    }),
    // The conversation shows it as taken back.
    ...Arr.flatMap(person.coachMessage, ({ createdAt: at, meals }) =>
      Arr.flatMap(meals ?? [], ({ action, id, title, totalKcal: kcal }) =>
        action !== 'logged' || there.has(id)
          ? []
          : [
              {
                day: day(at),
                told: goneMeal(
                  { id, at, title, food: { ...unnamed, name: title, portion: { ...nothing, kcal } } },
                  () => [],
                ),
              },
            ],
      ),
    ),
  ];
}

/** Plans, hunger and fasts: they were kept by the day already. */
function notesTold({ fastedMoment, hungerDay, meal, plannedMeal, user }: Person): OnDay[] {
  const there = new Set(Arr.map(meal, ({ id }) => id));
  return [
    ...Arr.map(hungerDay, ({ createdAt: at, date, level }) => ({
      day: dayOf(user.id, date),
      told: [{ event: HungerNoted.make({ level }), at }],
    })),
    ...Arr.map(fastedMoment, ({ createdAt: at, date, mealType }) => ({
      day: dayOf(user.id, date),
      told: [{ event: FastNoted.make({ mealType, fasted: true }), at }],
    })),
    ...Arr.map(plannedMeal, ({ createdAt: at, date, doneMealId: eaten, id: _id, userId: _user, ...plan }) => {
      // Removing a meal left its name on the plan, which could be eaten again.
      const doneMealId = eaten !== null && there.has(eaten) ? eaten : null;
      return { day: dayOf(user.id, date), told: [{ event: MealPlanned.make({ plan: { ...plan, doneMealId } }), at }] };
    }),
  ];
}

export function dayHistories(person: Person): ReadonlyArray<History<'Day', typeof Day, DayId>> {
  const days = Arr.groupBy([...mealsTold(person), ...goneTold(person), ...notesTold(person)], ({ day }) => day);
  return Arr.map(Rec.toEntries(days), ([, [first, ...rest]]) => ({
    aggregate: 'Day',
    id: first.day,
    events: inTime(Arr.flatMap([first, ...rest], ({ told }) => told)),
  }));
}
