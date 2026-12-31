import type { DaySummary } from "@gloups/domain/rules/day";

import type { WidgetDay } from "#native/services/Widget";

/** What the home screen widget says of a day. */
export const widgetDay = ({
  date,
  day,
}: {
  readonly date: string;
  readonly day: DaySummary;
}): WidgetDay => ({
  date,
  budget: day.budgetKcal,
  eaten: day.consumedKcal,
  remaining: day.remainingKcal,
  moved: day.activeDoneKcal,
  // An ordinary day guessed from the profile says nothing until they move.
  usual:
    day.usualSource === "watch" || day.activeDoneKcal > 0
      ? day.usualMovingKcal
      : 0,
  bonus:
    day.objectiveSource === "measured"
      ? Math.max(0, day.movingKcal - day.usualMovingKcal)
      : 0,
});
