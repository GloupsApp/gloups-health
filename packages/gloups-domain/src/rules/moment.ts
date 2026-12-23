import * as Arr from 'effect/Array';

import type { MealType } from './meal.ts';

interface Eaten {
  readonly mealType: MealType;
  readonly eatenAt: number;
  readonly totalKcal: number;
}

export interface MomentGroup<M extends Eaten> {
  readonly mealType: MealType;
  readonly meals: readonly M[];
  readonly totalKcal: number;
}

/** Where a moment sits in a day, snacks aside: they take the place they fall in. */
const RANK: Record<MealType, number> = { breakfast: 0, snack: 1, lunch: 2, dinner: 4 };

/**
 * The day read as it was eaten rather than as it was photographed, and given
 * back the other way round: dinner on top, breakfast at the bottom. What was
 * just eaten is what someone opens the app to see, and it should not take a
 * scroll. A breakfast logged at noon still goes back among the breakfasts, and
 * a snack keeps the place its clock gives it between two meals.
 *
 * Consecutive snacks share a section, and a main moment is one section however
 * often it was noted, each meal still its own card: a snack eaten between two
 * breakfasts goes after both.
 */
export function groupByMoment<M extends Eaten>(meals: readonly M[]): MomentGroup<M>[] {
  const anchors = Arr.filter(meals, (meal) => meal.mealType !== 'snack').sort(
    (left, right) => RANK[left.mealType] - RANK[right.mealType] || left.eatenAt - right.eatenAt,
  );
  const snacks = Arr.filter(meals, (meal) => meal.mealType === 'snack').sort(
    (left, right) => left.eatenAt - right.eatenAt,
  );

  const groups: { mealType: MealType; meals: M[]; totalKcal: number }[] = [];
  const place = (meal: M) => {
    const last = groups.at(-1);
    if (last !== undefined && last.mealType === meal.mealType) {
      last.meals.push(meal);
      last.totalKcal += meal.totalKcal;
    } else {
      groups.push({ mealType: meal.mealType, meals: [meal], totalKcal: meal.totalKcal });
    }
  };

  let placed = 0;
  for (const [index, anchor] of anchors.entries()) {
    if (anchors[index - 1]?.mealType !== anchor.mealType) {
      // A snack goes before a moment only when it comes before every meal from
      // that moment on: a breakfast noted late must not pull the afternoon down.
      const earliest = Arr.reduce(anchors.slice(index), Infinity, (min, meal) => Math.min(min, meal.eatenAt));
      const before = Arr.takeWhile(snacks.slice(placed), (snack) => snack.eatenAt <= earliest);
      Arr.forEach(before, place);
      placed += before.length;
    }
    place(anchor);
  }
  Arr.forEach(snacks.slice(placed), place);

  // Latest first, inside each section as well as between them.
  return Arr.map(groups.reverse(), (group) => ({ ...group, meals: group.meals.reverse() }));
}
