import type { DayState } from "@gloups/domain/Day/Day.state";
import { monthOf } from "@gloups/domain/Journal/Month.id";
import type { BookDay } from "@gloups/domain/Journal/MonthBook.view";
import type { BodyFacts } from "@gloups/domain/rules/body";
import { addDays, daysBetween, mondayOf } from "@gloups/domain/rules/calendar";
import type { Language } from "@gloups/domain/rules/language";
import {
  type Lever,
  type LeverDay,
  leverWeek,
} from "@gloups/domain/rules/lever";
import { totalsOf } from "@gloups/domain/rules/meal";
import type { DayPoint, Progress } from "@gloups/domain/rules/progress";
import {
  progressReport,
  REPORT_LOOKBACK_DAYS,
} from "@gloups/domain/rules/progress-report";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Option from "effect/Option";

import { MINUS_SIGN } from "#format/format";
import { formatSignedKg } from "#format/progress-format";
import { t } from "#i18n/index";

/** The months the compass is read from, the oldest first. */
export const monthsUntil = (today: string): string[] =>
  Arr.dedupe(
    Arr.makeBy(REPORT_LOOKBACK_DAYS, (n) =>
      monthOf(addDays(today, n + 1 - REPORT_LOOKBACK_DAYS))
    )
  );

/**
 * How the person is doing. Today comes from the day itself: the months follow
 * it with a delay.
 */
export const progressOn = ({
  body,
  books,
  day,
  now,
  today,
}: {
  readonly books: readonly BookDay[];
  readonly day: DayState;
  readonly body: BodyFacts;
  readonly today: string;
  readonly now: number;
}): Progress =>
  progressReport({
    body,
    days: [
      ...Arr.filter(books, ({ date }) => date !== today),
      {
        date: today,
        fasted: day.fasted,
        hunger: day.hunger,
        meals: Arr.map(day.meals, (meal) => ({
          ...totalsOf(meal),
          eatenAt: meal.eatenAt,
          mealType: meal.mealType,
        })),
      },
    ],
    now,
    // What the person puts right says nothing of their week.
    portionFixes: [],
  });

/** Below this, the weekend and the week are the same week. */
const WEEKEND_GAP_SHOWN = 100;

const isWeekend = ({ date }: DayPoint) =>
  daysBetween(mondayOf(date), date) >= 5;

const gapOf = (days: readonly DayPoint[]) =>
  Num.sumAll(Arr.map(days, (day) => day.consumedKcal - day.budgetKcal)) /
  days.length;

/** Over four finished weeks, how far the weekend is from the objective, against the week. */
const weekendGapOf = (
  { month }: Pick<Progress, "month">,
  language: Language
): string | null => {
  const counted = Arr.filter(
    month.slice(-29, -1),
    (day) => day.logged && day.complete
  );
  const weekend = Arr.filter(counted, isWeekend);
  const weekdays = Arr.filter(counted, (day) => !isWeekend(day));

  if (weekend.length < 2 || weekdays.length < 4) {
    return null;
  }

  const gap = Math.round(gapOf(weekend) - gapOf(weekdays));

  return Math.abs(gap) < WEEKEND_GAP_SHOWN
    ? null
    : t(language, "home.compass.weekendGap", {
        gap: `${gap > 0 ? "+" : MINUS_SIGN}${Math.abs(gap)}`,
      });
};

/** The figures behind the challenge, each only once there is enough to say it. */
export const factsOf = ({
  language,
  progress,
  today,
}: {
  readonly progress: Pick<
    Progress,
    "consistency" | "month" | "startedOn" | "trend"
  >;
  readonly today: string;
  readonly language: Language;
}) => {
  const { consistency, startedOn, trend } = progress;

  return {
    tiles: [
      ...(trend === null
        ? []
        : [
            {
              label: t(language, "home.compass.perWeek"),
              value: `${formatSignedKg(trend.ratePerWeekKg, language)}\u00A0kg`,
            },
          ]),
      // An account of a day old has no fortnight to count yet.
      ...(daysBetween(startedOn, today) < 2
        ? []
        : [
            {
              label: t(language, "home.compass.daysLogged", {
                count: consistency.logged,
              }),
              value: t(language, "home.compass.consistency", consistency),
            },
          ]),
    ],
    weekendGap: weekendGapOf(progress, language),
  };
};

/** The challenge of this week, day by day. Null for one of another week. */
export const weekOf = ({
  lever,
  month,
  today,
}: {
  readonly lever: Lever | null;
  readonly month: readonly DayPoint[];
  readonly today: string;
}): LeverDay[] | null =>
  lever === null || lever.weekOf !== mondayOf(today)
    ? null
    : leverWeek(lever, month, today);

/** The days kept, out of those that are over or kept already. */
export const tally = (week: readonly LeverDay[]) => ({
  kept: Arr.countBy(week, (day) => day === "kept"),
  passed: Arr.countBy(week, (day) => day !== "ahead"),
});

/** The question to ask about the challenge, and the words on its button. */
export const askAbout = ({
  language,
  lever,
  week,
}: {
  readonly lever: Lever | null;
  readonly week: readonly LeverDay[] | null;
  readonly language: Language;
}) => {
  if (week !== null) {
    return {
      label: t(language, "home.compass.ask.review.label"),
      text: t(language, "home.compass.ask.review.text"),
    };
  }

  return Option.match(Option.fromNullOr(lever), {
    onNone: () => ({
      label: t(language, "home.compass.ask.pick.label"),
      text: t(language, "home.compass.ask.pick.text"),
    }),
    onSome: ({ title }) => ({
      label: t(language, "home.compass.ask.keep.label"),
      text: t(language, "home.compass.ask.keep.text", { title }),
    }),
  });
};
