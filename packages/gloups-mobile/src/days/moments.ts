// A day by its moments, latest first, as its page reads.
import type { Reading } from "@gloups/domain/Day/Reading";
import type { PastDayMeal } from "@gloups/domain/Journal/Habits.state";
import type { DaySummary } from "@gloups/domain/rules/day";
import type { MealType, MealView } from "@gloups/domain/rules/meal";
import { groupByMoment } from "@gloups/domain/rules/moment";
import type { PlannedMeal } from "@gloups/domain/rules/planned";
import { mealTypeAt } from "@gloups/domain/rules/slot";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Predicate from "effect/Predicate";
import * as Struct from "effect/Struct";

import { DUE_HOUR } from "../cards/AbsentMoment.ts";

/** A main moment: the ones a day can miss. */
export type MainMoment = keyof typeof DUE_HOUR;

const RANK: Readonly<Record<MealType, number>> = {
  breakfast: 0,
  dinner: 3,
  lunch: 1,
  snack: 2,
};

const latestFirst = Order.mapInput(
  Order.flip(Order.Number),
  ({ mealType }: Moment) => RANK[mealType]
);

export interface Moment {
  readonly mealType: MealType;
  readonly meals: readonly MealView[];
  readonly totalKcal: number;
  /** The plates still being read, and those that could not be. */
  readonly readings: readonly Reading[];
  /** Decided, and not eaten yet. */
  readonly planned: readonly PlannedMeal[];
  /** What the person eats at that moment again and again. */
  readonly usual: readonly PastDayMeal[];
  /** Why there is no meal, when one was expected. */
  readonly absent: "fasted" | "missing" | null;
}

const empty = (mealType: MealType): Moment => ({
  absent: null,
  mealType,
  meals: [],
  planned: [],
  readings: [],
  totalKcal: 0,
  usual: [],
});

/** Changes the first moment that fits, if there is one. */
const changed = (
  moments: readonly Moment[],
  fits: (moment: Moment) => boolean,
  change: (moment: Moment) => Moment
): Option.Option<readonly Moment[]> =>
  Arr.findFirstIndex(moments, fits).pipe(
    Option.flatMap((at) => Arr.modify(moments, at, change))
  );

const isOf = (mealType: MealType) => (moment: Moment) =>
  moment.mealType === mealType;

/** Puts it in its place in the day, under the moments that come after it. */
const placed = (
  moments: readonly Moment[],
  made: Moment
): readonly Moment[] => {
  const at = Arr.findFirstIndex(
    moments,
    ({ mealType }) => RANK[mealType] < RANK[made.mealType]
  );

  return Option.match(at, {
    onNone: () => Arr.append(moments, made),
    onSome: (index) => [
      ...Arr.take(moments, index),
      made,
      ...Arr.drop(moments, index),
    ],
  });
};

interface Eaten {
  readonly summary: DaySummary;
  readonly readings: readonly Reading[];
  readonly timeZone: string;
}

/** What was eaten, with the plates that will be meals once they are read. */
const eatenIn = ({ readings, summary, timeZone }: Eaten): readonly Moment[] =>
  Arr.reduce(
    // The others are about a meal that is there already.
    Arr.filter(readings, ({ aim }) => Predicate.isTagged(aim, "NewMeal")),
    Arr.map(groupByMoment(summary.meals), (group): Moment => ({
      ...empty(group.mealType),
      ...group,
    })) as readonly Moment[],
    (moments, reading) => {
      const mealType = mealTypeAt(reading.eatenAt, timeZone);
      const add = (moment: Moment) => ({
        ...moment,
        readings: Arr.append(moment.readings, reading),
      });

      return Option.getOrElse(changed(moments, isOf(mealType), add), () =>
        placed(moments, add(empty(mealType)))
      );
    }
  );

/** The moments still ahead, with a meal added to the one it is for. */
const ahead = (
  moments: readonly Moment[],
  mealType: MealType,
  add: (moment: Moment) => Moment
): readonly Moment[] =>
  Option.getOrElse(changed(moments, isOf(mealType), add), () =>
    Arr.append(moments, add(empty(mealType)))
  );

/** The main moments of the day, in its order. */
const MAIN = Struct.keys(DUE_HOUR);

/**
 * Today. A planned meal sits in its own moment, above what is already eaten
 * when that moment is still ahead; so does a usual one, which never goes into
 * a moment already eaten: the dessert goes above dinner, not into the
 * afternoon's snacks. A meal that did not happen keeps the place it has in the
 * day.
 */
export const todayMoments = ({
  hour,
  returning,
  skipped,
  usual,
  ...day
}: Eaten & {
  readonly usual: readonly PastDayMeal[];
  /** The hour on the phone's clock. */
  readonly hour: number;
  /** The moments the person usually goes without. */
  readonly skipped: readonly MealType[];
  /** Someone with no day before this one may not have had the app at breakfast. */
  readonly returning: boolean;
}): readonly Moment[] => {
  const { summary } = day;
  let eaten = eatenIn(day);
  let next: readonly Moment[] = [];

  for (const plan of summary.planned) {
    const add = (moment: Moment) => ({
      ...moment,
      planned: Arr.append(moment.planned, plan),
    });
    const joined = changed(eaten, isOf(plan.mealType), add);

    if (Option.isSome(joined)) {
      eaten = joined.value;
    } else {
      next = ahead(next, plan.mealType, add);
    }
  }

  for (const meal of usual) {
    next = ahead(next, meal.mealType, (moment) => ({
      ...moment,
      usual: Arr.append(moment.usual, meal),
    }));
  }

  const missing = Arr.filter(
    MAIN,
    (moment) =>
      returning &&
      hour >= DUE_HOUR[moment] &&
      !Arr.some(eaten, isOf(moment)) &&
      !Arr.contains(summary.fasted, moment) &&
      !Arr.contains(skipped, moment)
  );
  const absents = [
    ...Arr.map(summary.fasted, (mealType) => ["fasted", mealType] as const),
    ...Arr.map(missing, (mealType) => ["missing", mealType] as const),
  ];

  return Arr.reduce(
    absents,
    [...Arr.sort(next, latestFirst), ...eaten] as readonly Moment[],
    (moments, [absent, mealType]) =>
      Option.getOrElse(
        changed(
          moments,
          (moment) =>
            moment.mealType === mealType &&
            Arr.isReadonlyArrayEmpty(moment.meals) &&
            Arr.isReadonlyArrayEmpty(moment.readings),
          (moment) => ({ ...moment, absent })
        ),
        () => placed(moments, { ...empty(mealType), absent })
      )
  );
};

/** A day already lived: every main moment has its place, eaten or not. */
export const pastMoments = ({
  skipped,
  ...day
}: Eaten & {
  readonly skipped: readonly MealType[];
}): readonly Moment[] =>
  Arr.reduce(MAIN, eatenIn(day), (moments, mealType) => {
    const fasted = Arr.contains(day.summary.fasted, mealType);
    const isExpected = fasted || !Arr.contains(skipped, mealType);

    return Arr.some(moments, isOf(mealType)) || !isExpected
      ? moments
      : placed(moments, {
          ...empty(mealType),
          absent: fasted ? "fasted" : "missing",
        });
  });

/** Before then the evening is not a question yet. */
const EVENING_HOUR = 16;
/** Less than this left is no room for a dinner. */
const DINNER_KCAL = 150;

/** Whether to offer ideas for tonight: there is room, and nothing decided. */
export const isEveningOpen = ({
  hour,
  summary,
}: {
  readonly hour: number;
  readonly summary: DaySummary;
}): boolean =>
  hour >= EVENING_HOUR &&
  Arr.isReadonlyArrayNonEmpty(summary.meals) &&
  summary.remainingKcal >= DINNER_KCAL &&
  !Arr.some(
    [...summary.planned, ...summary.meals],
    ({ mealType }) => mealType === "dinner"
  );
