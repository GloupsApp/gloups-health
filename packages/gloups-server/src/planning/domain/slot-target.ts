import { dayKey, mealTargetKcal, mealTypeForHour, type DaySummary, type MealType } from '@gloups/contracts';
import { Array as Arr, Option, pipe } from 'effect';
import { dual } from 'effect/Function';
import { localHour } from '../../shared/domain/local-hour';

const MAIN_MOMENTS: MealType[] = ['breakfast', 'lunch', 'dinner'];
/** Below this, a slot is not worth a meal: its day is already full. */
export const MIN_KCAL = 150;
/** How far past its part a meal may go before it eats into the dessert. */
const OVERSHOOT = 1.1;

interface SlotInput {
  date: string;
  mealType: MealType;
  now: Date;
  timeZone: string;
  skipped: MealType[];
  /** The other moments of that day planned in the same breath: still open, whatever was eaten. */
  planning?: MealType[];
}

export interface SlotTarget {
  /** What the day has left, the meal being replaced counted back in. */
  remainingKcal: number;
  kcal: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  fiberG: number;
}

/**
 * What one meal of a day should bring. A meal already planned in that slot is
 * the one being replaced, so its calories count back in; today, the moments
 * the clock has left behind are over.
 */
export const slotTarget: {
  (input: SlotInput): (summary: DaySummary) => SlotTarget;
  (summary: DaySummary, input: SlotInput): SlotTarget;
} = dual(2, (summary: DaySummary, input: SlotInput): SlotTarget => {
  const replaced =
    Option.getOrUndefined(Arr.findFirst(summary.planned, (meal) => meal.mealType === input.mealType))?.totalKcal ??
    0;
  const remainingKcal = summary.remainingKcal - summary.plannedKcal + replaced;
  const moment =
    input.date === dayKey(input.now, input.timeZone)
      ? mealTypeForHour(localHour(input.now, input.timeZone))
      : 'breakfast';
  const past = moment === 'breakfast' ? 0 : moment === 'lunch' ? 1 : 2;

  const kcal = mealTargetKcal({
    mealType: input.mealType,
    budgetKcal: summary.budgetKcal,
    remainingKcal,
    settled: Arr.filter(
      [
        ...MAIN_MOMENTS.slice(0, past),
        ...pipe(
          summary.meals,
          Arr.filter((meal) => meal.status !== 'failed'),
          Arr.map((meal) => meal.mealType),
        ),
        ...Arr.map(summary.planned, (meal) => meal.mealType),
        ...summary.fasted,
      ],
      (moment) => !(input.planning ?? []).includes(moment),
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
});

/** The most a meal may bring: a meal that does not fit is not a plan, whatever the model believes. */
export function ceilingKcal(target: SlotTarget): number {
  return Math.min(target.remainingKcal, Math.round(target.kcal * OVERSHOOT));
}
