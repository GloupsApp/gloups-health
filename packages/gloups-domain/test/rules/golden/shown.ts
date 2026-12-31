import * as Arr from 'effect/Array';

import type { DaySummary } from '../../../src/rules/day.ts';

/**
 * A day as `days.json` keeps it: every figure, with the meals down to their
 * totals and the fortnight to one entry a day, such as `410w` for 410 kcal worn.
 */
export function shown({ meals, recentActivity, planned, ...figures }: DaySummary) {
  return {
    ...figures,
    recentActivity: Arr.join(
      Arr.map(recentActivity, ({ activeKcal, worn }) => `${activeKcal}${worn ? 'w' : ''}`),
      ' ',
    ),
    planned: Arr.map(planned, (plan) => plan.title),
    meals: Arr.map(meals, (meal) =>
      Arr.join(
        Arr.map(
          [
            meal.id,
            meal.totalKcal,
            meal.kcalLow,
            meal.kcalHigh,
            meal.proteinG,
            meal.carbG,
            meal.fatG,
            meal.fiberG,
            meal.alcoholG,
          ],
          String,
        ),
        ' ',
      ),
    ),
  };
}
