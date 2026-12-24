import * as Arr from 'effect/Array';
import * as Str from 'effect/String';

import { isTurnId } from '../Coach/Turn.id.ts';
import { favoriteKcal } from '../rules/favorite.ts';
import { totalsOf } from '../rules/meal.ts';
import { exchangesOf, turnIn } from './coach-history.ts';
import { mealsOf } from './meals.ts';
import type { Person, Table, UnmappedRow } from './PersonRows.ts';

/** Rows that are what they should be, and that the others contradict. The model would lose or change something of each. */
export function strayRows(person: Person): UnmappedRow[] {
  const { user } = person;
  const named = (table: Table, rows: ReadonlyArray<{ readonly id: string }>): UnmappedRow[] =>
    Arr.map(rows, ({ id }) => ({ table, id }));
  const without = <Row extends { readonly id: string }>(
    table: Table,
    rows: readonly Row[],
    isRight: (row: Row) => boolean,
  ) => named(table, Arr.filter(rows, (row) => !isRight(row)));

  const made = new Map(Arr.map(mealsOf(person), ({ meal }) => [meal.id, meal] as const));
  const plans = new Set(Arr.map(person.plannedMeal, ({ id }) => id));
  const deleted = new Set(Arr.map(person.weightTombstone, ({ measuredAt }) => measuredAt));
  const { exchanges, strays } = exchangesOf(person);
  const turnOf = turnIn(person);
  const neverReviewed = user.reviewAfter === null;

  return [
    // A correction without a review behind it, or a review that says nothing of the next.
    ...(neverReviewed && user.budgetAdjustKcal !== 0 ? named('user', [user]) : []),
    ...(neverReviewed ? named('budgetAdjustment', person.budgetAdjustment) : []),
    // A synced reading at an instant they deleted never comes back.
    ...without('weightEntry', person.weightEntry, ({ measuredAt, source }) =>
      source === 'manual' || !deleted.has(measuredAt),
    ),
    // A meal is the sum of its lines, and keeps one.
    ...without('meal', person.meal, ({ id, totalKcal }) => {
      const meal = made.get(id);
      return meal !== undefined && meal.items.length > 0 && totalsOf(meal).totalKcal === totalKcal;
    }),
    ...without('mealItem', person.mealItem, ({ mealId }) => made.has(mealId)),
    // Removing a meal removes its photos: one of someone else's would go with it.
    ...without('mealPhoto', person.mealPhoto, ({ key, mealId }) =>
      made.has(mealId) && Str.startsWith(key, `${user.id}/`),
    ),
    ...without('favorite', person.favorite, ({ items, totalKcal }) =>
      favoriteKcal(Arr.map(items, ({ hidden, name, ...portion }) => ({ name, hidden, portion }))) === totalKcal,
    ),
    ...without('shoppingItem', person.shoppingItem, ({ plannedMealId }) =>
      plannedMealId === null || plans.has(plannedMealId),
    ),
    ...named('coachMessage', strays),
    ...Arr.flatMap(exchanges, (exchange) =>
      isTurnId(turnOf(exchange)) ? [] : named('coachMessage', [exchange.asked]),
    ),
  ];
}
