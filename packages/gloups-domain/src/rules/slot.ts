import * as Arr from 'effect/Array';
import { dual, pipe } from 'effect/Function';
import * as Num from 'effect/Number';
import * as Order from 'effect/Order';

import { atWallClock, dayKey, dayWindow, localHour, localMinuteOfDay } from './calendar.ts';
import { type MealType, mealTypeForHour } from './meal.ts';

/** How far back to look for the hour this person keeps for a given meal. */
const LEARN_FROM = 30;
/** Fewer meals than this do not make a habit. */
const MIN_LEARNT = 3;

/** Where a named meal lands when nothing is known about this person's hours. */
const DEFAULT_MINUTES: Record<Exclude<MealType, 'snack'>, number> = {
  breakfast: 8 * 60 + 30,
  lunch: 12 * 60 + 30,
  dinner: 19 * 60 + 30,
};

/** The moment of the day on the person's own clock. */
export const mealTypeAt: {
  (timeZone: string): (at: number) => MealType;
  (at: number, timeZone: string): MealType;
} = dual(2, (at: number, timeZone: string): MealType => mealTypeForHour(localHour(at, timeZone)));

function median(values: readonly number[], otherwise: number): number {
  return Arr.sort(values, Num.Order)[Math.floor(values.length / 2)] ?? otherwise;
}

export interface Placement {
  readonly mealType: MealType;
  /** When it was noted, or the hour it holds today. */
  readonly loggedAt: number;
  /** The person's latest meals, in any order: that day's, and enough before it to know their hours. */
  readonly recent: readonly { readonly mealType: MealType; readonly eatenAt: number }[];
  readonly timeZone: string;
}

/**
 * When a meal is noted late, the clock says nothing useful: a breakfast typed
 * in at noon was eaten this morning, and left at noon it reads after the lunch
 * it came before. This puts it where it belongs.
 *
 * Today's meal of the same moment wins, because the lines then land inside it
 * rather than beside it: that is what keeps a day to one breakfast. Otherwise
 * the clock is trusted whenever it agrees with the moment, and only a real
 * disagreement moves the meal, to the hour this person usually keeps for it or
 * to a sensible one. Only ever earlier: nothing gets moved into the future.
 */
export function placeInSlot({ mealType, loggedAt, recent, timeZone }: Placement): number {
  // A snack has no hour of its own: it happened when it was noted.
  if (mealType === 'snack') return loggedAt;

  const date = dayKey(loggedAt, timeZone);
  const { start } = dayWindow(date, timeZone);
  const same = pipe(
    recent,
    Arr.filter((meal) => meal.mealType === mealType && meal.eatenAt <= loggedAt),
    Arr.map((meal) => meal.eatenAt),
  );

  const today = Arr.filter(same, (eatenAt) => eatenAt >= start);
  if (Arr.isArrayNonEmpty(today)) return Arr.min(today, Num.Order);

  // The clock agrees with the moment, so it was eaten about now: a dinner
  // noted at half past eight was eaten at half past eight, not at the hour
  // dinners usually start.
  if (mealTypeAt(loggedAt, timeZone) === mealType) return loggedAt;

  const learnt = pipe(
    same,
    Arr.sort(Order.flip(Num.Order)),
    Arr.take(LEARN_FROM),
    Arr.map((eatenAt) => localMinuteOfDay(eatenAt, timeZone)),
  );
  const usual = DEFAULT_MINUTES[mealType];
  const minutes = learnt.length < MIN_LEARNT ? usual : median(learnt, usual);
  return Math.min(loggedAt, atWallClock(date, minutes, timeZone));
}
