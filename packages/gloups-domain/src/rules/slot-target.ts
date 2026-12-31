import * as Arr from 'effect/Array';
import { pipe } from 'effect/Function';
import * as Option from 'effect/Option';

import { dayKey } from './calendar.ts';
import type { DaySummary } from './day.ts';
import type { MealType } from './meal.ts';
import { mealTargetKcal } from './planned.ts';
import { mealTypeAt } from './slot.ts';

const MAIN_MOMENTS: readonly MealType[] = ['breakfast', 'lunch', 'dinner'];
/** Below this, a slot is not worth a meal: its day is already full. */
export const MIN_KCAL = 150;
/** How far past its part a meal may go before it eats into the dessert. */
const OVERSHOOT = 1.1;

export interface SlotTarget {
  /** What the day has left, the meal being replaced counted back in. */
  readonly remainingKcal: number;
  readonly kcal: number;
  readonly proteinG: number;
  readonly carbG: number;
  readonly fatG: number;
  readonly fiberG: number;
}

/**
 * What one meal of a day should bring. A meal already planned in that slot is
 * the one being replaced, so its calories count back in; today, the moments
 * the clock has left behind are over.
 */
export function slotTarget(input: {
  readonly summary: DaySummary;
  readonly date: string;
  readonly mealType: MealType;
  readonly now: number;
  readonly timeZone: string;
  /** The moments the person usually goes without. */
  readonly skipped: readonly MealType[];
  /** The other moments of that day planned in the same breath: still open, whatever was eaten. */
  readonly planning?: readonly MealType[];
}): SlotTarget {
  const { summary, mealType, planning = [] } = input;
  const replaced = pipe(
    Arr.findFirst(summary.planned, (meal) => meal.mealType === mealType),
    Option.match({ onNone: () => 0, onSome: (meal) => meal.totalKcal }),
  );
  const remainingKcal = summary.remainingKcal - summary.plannedKcal + replaced;
  const moment = input.date === dayKey(input.now, input.timeZone) ? mealTypeAt(input.now, input.timeZone) : 'breakfast';
  const past = moment === 'breakfast' ? 0 : moment === 'lunch' ? 1 : 2;

  const kcal = mealTargetKcal({
    mealType,
    budgetKcal: summary.budgetKcal,
    remainingKcal,
    settled: Arr.filter(
      [
        ...MAIN_MOMENTS.slice(0, past),
        ...Arr.map(summary.meals, (meal) => meal.mealType),
        ...Arr.map(summary.planned, (meal) => meal.mealType),
        ...summary.fasted,
      ],
      (one) => !planning.includes(one),
    ),
    skipped: input.skipped,
  });
  const part = summary.budgetKcal > 0 ? kcal / summary.budgetKcal : 0;

  return {
    remainingKcal,
    kcal,
    proteinG: summary.protein.targetG * part,
    carbG: summary.carb.targetG * part,
    fatG: summary.fat.targetG * part,
    fiberG: summary.fiber.targetG * part,
  };
}

/** The most a meal may bring: a meal that does not fit is not a plan, whatever the model believes. */
export function ceilingKcal(target: SlotTarget): number {
  return Math.min(target.remainingKcal, Math.round(target.kcal * OVERSHOOT));
}
