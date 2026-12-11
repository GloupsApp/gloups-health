import * as Arr from 'effect/Array';
import type { Meal, MealType } from './meal';

export interface MomentGroup {
  mealType: MealType;
  meals: Meal[];
  totalKcal: number;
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
export function groupByMoment(meals: Meal[]): MomentGroup[] {
  const counted = Arr.filter(meals, (meal) => meal.status !== 'failed');
  const anchors = Arr.filter(counted, (meal) => meal.mealType !== 'snack').sort(
      (left, right) =>
        RANK[left.mealType] - RANK[right.mealType] || left.eatenAt.getTime() - right.eatenAt.getTime(),
    );
  const snacks = Arr.filter(counted, (meal) => meal.mealType === 'snack').sort(
    (left, right) => left.eatenAt.getTime() - right.eatenAt.getTime(),
  );

  // A snack goes before a moment only when it comes before every meal from
  // that moment on: a breakfast noted late must not pull the afternoon down.
  const earliest = Array.from<number>({ length: anchors.length });
  let min = Infinity;
  for (let index = anchors.length - 1; index >= 0; index -= 1) {
    min = Math.min(min, anchors[index].eatenAt.getTime());
    earliest[index] = min;
  }

  const ordered: Meal[] = [];
  let placed = 0;
  for (let index = 0; index < anchors.length; index += 1) {
    const anchor = anchors[index];
    if (index === 0 || anchors[index - 1].mealType !== anchor.mealType) {
      while (placed < snacks.length && snacks[placed].eatenAt.getTime() <= earliest[index]) {
        ordered.push(snacks[placed]);
        placed += 1;
      }
    }
    ordered.push(anchor);
  }
  ordered.push(...snacks.slice(placed));

  const groups: MomentGroup[] = [];
  for (const meal of ordered) {
    const last = groups[groups.length - 1];
    if (last !== undefined && last.mealType === meal.mealType) {
      last.meals.push(meal);
      last.totalKcal += meal.totalKcal;
      continue;
    }
    groups.push({ mealType: meal.mealType, meals: [meal], totalKcal: meal.totalKcal });
  }

  // Latest first, inside each section as well as between them.
  return Arr.map(groups.reverse(), (group) => ({ ...group, meals: [...group.meals].reverse() }));
}
