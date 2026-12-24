// The days before today, as the journal lists them.
import type { Entry } from "@gloups/client/Outbox";
import { shownDay } from "@gloups/client/overlay";
import type { SavedDay } from "@gloups/client/saved";
import { streamsOf } from "@gloups/client/Write";
import { dateOf, DayId } from "@gloups/domain/Day/Day.id";
import type { BookDay } from "@gloups/domain/Journal/MonthBook.view";
import { addDays, atWallClock } from "@gloups/domain/rules/calendar";
import type { Language } from "@gloups/domain/rules/language";
import { mealView } from "@gloups/domain/rules/meal";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Str from "effect/String";
import type * as Component from "effect/ui/Component";

import { formatFullReadingDay } from "#format/progress-format";
import { t } from "#i18n/index";

import { type CardMeal, cardMeal } from "../cards/MealCard.ts";
import type { PhoneTime } from "./phone-time.ts";

export interface PastDay {
  readonly date: string;
  /** Latest first. Never empty. */
  readonly meals: readonly CardMeal[];
  readonly totalKcal: number;
}

const DAY = "Day/";

/** The days that what waits on this phone shows on. */
export const touchedBy = (entries: readonly Entry[]): readonly DayId[] =>
  Arr.dedupe(
    Arr.flatMap(entries, ({ draft }) =>
      Arr.flatMap(streamsOf(draft.write), (stream) =>
        Str.startsWith(stream, DAY)
          ? [DayId.make(Str.slice(stream, DAY.length))]
          : []
      )
    )
  );

const pastDay = (date: string, meals: readonly CardMeal[]): PastDay => ({
  date,
  meals,
  totalKcal: Num.sumAll(Arr.map(meals, ({ totalKcal }) => totalKcal)),
});

const latestMeal = Order.mapInput(
  Order.flip(Order.Number),
  ({ eatenAt }: CardMeal) => eatenAt
);
const latestDay = Order.mapInput(
  Order.flip(Order.String),
  ({ date }: PastDay) => date
);

/**
 * The days found so far, latest first. The search is an answer of a moment ago:
 * a day this phone wrote to since is read from its own sheet, over what waits.
 */
export const pastDays = ({
  ended,
  entries,
  found,
  isShown = () => true,
  sheets,
}: {
  readonly found: readonly BookDay[];
  /** Whether there are no days before those found. */
  readonly ended: boolean;
  readonly entries: readonly Entry[];
  /** The sheets of the days this phone wrote to. */
  readonly sheets: Component.KeyedResults<typeof SavedDay>;
  /** Which of their meals belong here. */
  readonly isShown?: ((meal: CardMeal) => boolean) | undefined;
}): readonly PastDay[] => {
  const read = Arr.flatMap(sheets, ({ args: { day }, result }) =>
    result.pipe(
      AsyncResult.value,
      Option.match({
        onNone: () => [],
        onSome: (sheet) => {
          const { meals } = shownDay({
            day,
            entries,
            sheet: Option.some(sheet),
          });
          const cards = Arr.map(meals, (meal) => cardMeal(mealView(meal)));

          return [
            pastDay(
              dateOf(day),
              Arr.sort(Arr.filter(cards, isShown), latestMeal)
            ),
          ];
        },
      })
    )
  );
  const others = Arr.filter(
    found,
    ({ date }) => !Arr.some(read, (day) => day.date === date)
  );
  const oldest = ended
    ? ""
    : Option.match(Arr.last(found), {
        onNone: () => "",
        onSome: ({ date }) => date,
      });

  return Arr.sort(
    [
      ...Arr.map(others, ({ date, meals }) => pastDay(date, meals)),
      // One before them comes in its turn, with the days around it.
      ...Arr.filter(
        read,
        ({ date, meals }) =>
          date >= oldest && Arr.isReadonlyArrayNonEmpty(meals)
      ),
    ],
    latestDay
  );
};

/** What a day is called in the journal: "Today", "Yesterday", or its date. */
export const dayLabel = ({
  date,
  language,
  time,
}: {
  readonly date: string;
  readonly language: Language;
  readonly time: PhoneTime;
}): string => {
  if (date === time.date) {
    return t(language, "logging.history.today");
  }

  return date === addDays(time.date, -1)
    ? t(language, "logging.history.yesterday")
    : formatFullReadingDay(atWallClock(date, 12 * 60, time.timeZone), language);
};
