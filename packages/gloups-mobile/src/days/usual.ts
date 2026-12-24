import type { PastDayMeal } from "@gloups/domain/Journal/Habits.state";
import type { DaySummary } from "@gloups/domain/rules/day";
import type { MealType } from "@gloups/domain/rules/meal";
import * as Arr from "effect/Array";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

/** The days a meal has to come back on, among the recent ones, to be the usual one. */
const USUAL_DAYS = 3;

/**
 * The moments that still wait for what is usual there. The breakfast is not
 * asked once the day has moved on to lunch, the dessert only once dinner is in.
 */
const waiting = ({
  fasted,
  meals,
  planned,
}: DaySummary): readonly MealType[] => {
  const isUnplanned = (moment: MealType) =>
    !Arr.some(planned, ({ mealType }) => mealType === moment);
  const dinner = Arr.filter(meals, ({ mealType }) => mealType === "dinner");
  // Only today's word counts: a breakfast logged day after day beats a profile
  // that says it is usually skipped.
  const breakfast =
    Arr.every(meals, ({ mealType }) => mealType === "snack") &&
    !Arr.contains(fasted, "breakfast");
  const dessert =
    Arr.isReadonlyArrayNonEmpty(dinner) &&
    !Arr.some(
      meals,
      ({ eatenAt, mealType }) =>
        mealType === "snack" &&
        Arr.some(dinner, (one) => eatenAt >= one.eatenAt)
    );

  return Arr.filter(
    [
      ...(breakfast ? ["breakfast" as const] : []),
      ...(dessert ? ["snack" as const] : []),
    ],
    isUnplanned
  );
};

const nameOf = ({ mealType, title }: PastDayMeal) =>
  `${mealType}:${Str.replaceAll(Str.toLowerCase(title), /[^a-z0-9]+/gu, "")}`;

/**
 * The breakfast or the dessert eaten the same way day after day, for a day
 * that has none yet: each as it was the last time, to be logged again.
 */
export const usualMeals = ({
  meals,
  summary,
  today,
}: {
  /** The person's latest meals, latest first. */
  readonly meals: readonly PastDayMeal[];
  readonly summary: DaySummary;
  readonly today: string;
}): readonly PastDayMeal[] => {
  const moments = waiting(summary);
  const named = Arr.groupBy(
    Arr.filter(
      meals,
      ({ date, mealType }) => date !== today && Arr.contains(moments, mealType)
    ),
    nameOf
  );

  return Arr.flatMap(Rec.values(named), (same) =>
    Arr.dedupe(Arr.map(same, ({ date }) => date)).length >= USUAL_DAYS
      ? [Arr.headNonEmpty(same)]
      : []
  );
};
