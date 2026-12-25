import * as Animation from "@effect/ui-native/kit/Animation";
import type { Entry } from "@gloups/client/Outbox";
import { NoteFast } from "@gloups/domain/Day/NoteFast.command";
import type { PastDayMeal } from "@gloups/domain/Journal/Habits.state";
import { totalsOf } from "@gloups/domain/rules/meal";
import type { PlannedMeal } from "@gloups/domain/rules/planned";
import * as Arr from "effect/Array";
import * as Schema from "effect/Schema";

import { arrive, spring } from "#kit/motion";
import type { Look } from "#kit/theme";

import { AbsentMoment } from "../../cards/AbsentMoment.ts";
import { cardMeal, MealCard } from "../../cards/MealCard.ts";
import { PlannedCard } from "../../cards/PlannedCard.ts";
import type { Moment } from "../moments.ts";
import { DayGroup } from "./DayGroup.ts";
import { ReadingRow, waitingReadings } from "./ReadingRow.ts";

/** A moment one can go without: nobody goes without a snack. */
type Skippable = (typeof NoteFast.fields.mealType)["Type"];
const isSkippable = Schema.is(NoteFast.fields.mealType);

interface Options<Msg> {
  readonly moments: readonly Moment[];
  /** What waits on this phone. */
  readonly entries: readonly Entry[];
  /** Whether the first meals are in place: a later one just appears. */
  readonly arrived: boolean;
  readonly onFast: (said: {
    readonly mealType: Skippable;
    readonly fasted: boolean;
  }) => Msg;
  readonly onOpenMeal: (id: string) => Msg;
  readonly onOpenPlan: (plan: PlannedMeal) => Msg;
  readonly onOpenReading: (mealId: string) => Msg;
  readonly onRepeat: (meal: PastDayMeal) => Msg;
}

/** The first meals of the day rise in turn. One logged later pops in. */
const entrance = <Msg>(h: Look<Msg>, order: number, arrived: boolean) => {
  const { app } = h.reads;

  if (!arrived || app.reduceMotion) {
    return arrive(app, order);
  }

  return Animation.style(
    { opacity: 1, transform: [{ scale: 1 }] },
    spring(app, "settle"),
    { opacity: 1, transform: [{ scale: 0.96 }] }
  );
};

/** Today by its moments, each a card of rows, in the order they were eaten. */
export const TodayMoments = <Msg>(
  h: Look<Msg>,
  {
    arrived,
    entries,
    moments,
    onFast,
    onOpenMeal,
    onOpenPlan,
    onOpenReading,
    onRepeat,
  }: Options<Msg>
) => {
  const waiting = waitingReadings(entries);
  const meals = Arr.flatMap(moments, (moment) => moment.meals);

  return Arr.map(moments, (moment, index) => {
    const { absent, mealType } = moment;

    return DayGroup(h, {
      index,
      moment,
      rows: [
        ...Arr.map(moment.readings, (reading) => ({
          key: `reading:${reading.id}`,
          row: ReadingRow(h, {
            isWaiting: waiting.has(reading.id),
            mealType,
            onOpen: onOpenReading(reading.mealId),
            reading,
          }),
        })),
        ...Arr.map(moment.planned, (plan) => ({
          key: "planned",
          row: PlannedCard(h, {
            id: mealType,
            meal: plan,
            onPress: onOpenPlan(plan),
          }),
        })),
        ...Arr.map(moment.usual, (meal) => ({
          key: `usual:${meal.id}`,
          row: PlannedCard(h, {
            id: meal.id,
            meal: { ...meal, totalKcal: totalsOf(meal).totalKcal },
            onPress: onRepeat(meal),
            usual: true,
          }),
        })),
        ...(absent !== null && isSkippable(mealType)
          ? [
              {
                key: "absent",
                row: AbsentMoment(h, {
                  key: `${mealType}:${index}`,
                  onEmit: {
                    Said: ({ fasted }) => onFast({ fasted, mealType }),
                  },
                  props: { fasted: absent === "fasted", moment: mealType },
                }),
              },
            ]
          : []),
        ...Arr.map(moment.meals, (meal) => ({
          key: meal.id,
          row: h.view
            .pipe(entrance(h, meals.indexOf(meal) + 1, arrived))
            .children(
              MealCard(h, {
                meal: cardMeal(meal),
                moment: false,
                onOpen: onOpenMeal(meal.id),
              })
            ),
        })),
      ],
    }).key(`${mealType}:${index}`);
  });
};
