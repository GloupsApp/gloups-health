// The days before today, as the journal lists them.
import type { GloupsUI } from "@gloups/client/GloupsUI";
import type { Entry } from "@gloups/client/Outbox";
import { shownDay } from "@gloups/client/overlay";
import type { SavedDay } from "@gloups/client/saved";
import type { Waiting } from "@gloups/client/waiting";
import { streamsOf } from "@gloups/client/Write";
import type { BodyState } from "@gloups/domain/Body/Body.state";
import { dateOf, DayId } from "@gloups/domain/Day/Day.id";
import { addDays, atWallClock } from "@gloups/domain/rules/calendar";
import { dayObjectives } from "@gloups/domain/rules/day";
import type { Language } from "@gloups/domain/rules/language";
import { mealView } from "@gloups/domain/rules/meal";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Predicate from "effect/Predicate";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Str from "effect/String";
import type * as Component from "effect/ui/Component";
import type * as Query from "effect/ui/Query";

import { formatFullReadingDay } from "#format/progress-format";
import { t } from "#i18n/index";
import type { PhoneTime } from "#sync/clock";

import { type CardMeal, cardMeal } from "../cards/MealCard.ts";

export interface PastDay {
  readonly date: string;
  /** Latest first. Never empty. */
  readonly meals: readonly CardMeal[];
  readonly totalKcal: number;
}

/** Before any answer, there may be days to come. */
const NO_ANSWER = { _tag: "Available" } as const;

const DAY = "Day/";

type History = Component.QueryResultOf<
  Component.QueryOne<typeof GloupsUI.MealHistory>
>;

/** Whether to ask for the days before those found: also after a failure. */
export const canLoadMore = (history: History): boolean =>
  history.pipe(
    AsyncResult.value,
    Option.exists(
      ({ more }) =>
        Predicate.isTagged(more, "Available") ||
        Predicate.isTagged(more, "Failed")
    )
  );

/** The days that what waits on this phone shows on. */
const touchedBy = (entries: readonly Entry[]): readonly DayId[] =>
  Arr.dedupe(
    Arr.flatMap(entries, ({ draft }) =>
      Arr.flatMap(streamsOf(draft.write), (stream) =>
        Str.startsWith(stream, DAY)
          ? [DayId.make(Str.slice(stream, DAY.length))]
          : []
      )
    )
  );

/** Those a page follows already, and those this phone has just written to. */
export const touchedSince = ({
  outbox,
  touched,
}: {
  readonly outbox: Query.Result<typeof Waiting>;
  readonly touched: readonly DayId[];
}): readonly DayId[] =>
  Arr.union(
    touched,
    outbox.pipe(
      AsyncResult.value,
      Option.match({
        onNone: () => [],
        onSome: ({ entries }) => touchedBy(entries),
      })
    )
  );

/** Whether a write that waits takes the meal off that day. */
const isTakenOff = ({
  day,
  entries,
  mealId,
}: {
  readonly day: DayId;
  readonly entries: readonly Entry[];
  readonly mealId: string;
}) =>
  Arr.some(
    entries,
    ({ draft: { write } }) =>
      (Predicate.isTagged(write, "RemoveMeal") &&
        write.day === day &&
        write.mealId === mealId) ||
      (Predicate.isTagged(write, "MoveMeal") &&
        write.from === day &&
        write.mealId === mealId)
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

interface Journal {
  /** Latest first. */
  readonly days: readonly PastDay[];
  /** Whether there are no days before these. */
  readonly ended: boolean;
  /** Whether the days before are on their way. */
  readonly isLoading: boolean;
}

export const emptyJournal: Journal = {
  days: [],
  ended: false,
  isLoading: false,
};

/**
 * The days found so far. The search is an answer of a moment ago: a day this
 * phone wrote to since is read from its own sheet, over what waits.
 */
export const journalOf = ({
  entries,
  history,
  isShown = () => true,
  sheets,
}: {
  readonly history: History;
  readonly entries: readonly Entry[];
  /** The sheets of the days this phone wrote to. */
  readonly sheets: Component.KeyedResults<typeof SavedDay>;
  /** Which of their meals belong here. */
  readonly isShown?: ((meal: CardMeal) => boolean) | undefined;
}): Journal => {
  const { items: found, more } = history.pipe(
    AsyncResult.value,
    Option.getOrElse(() => ({ items: [], more: NO_ANSWER }))
  );
  const ended = Predicate.isTagged(more, "End");
  const read = Arr.map(sheets, ({ args: { day }, result }) => {
    const date = dateOf(day);
    const sheet = AsyncResult.value(result);
    const cards = Arr.map(
      shownDay({ day, entries, sheet }).meals,
      (meal): CardMeal => cardMeal(mealView(meal))
    );
    // A sheet nobody could read yet: what waits, over the answer.
    const others = Option.isSome(sheet)
      ? []
      : Arr.filter(
          Arr.flatMap(found, (one) => (one.date === date ? one.meals : [])),
          ({ id }) =>
            !Arr.some(cards, (card) => card.id === id) &&
            !isTakenOff({ day, entries, mealId: id })
        );

    return pastDay(
      date,
      Arr.sort(Arr.filter([...cards, ...others], isShown), latestMeal)
    );
  });
  const others = Arr.filter(
    found,
    ({ date }) => !Arr.some(read, (day) => day.date === date)
  );
  const oldest = found.at(-1)?.date;

  return {
    days: Arr.sort(
      [
        ...Arr.map(others, ({ date, meals }) => pastDay(date, meals)),
        // One before them comes in its turn, with the days around it.
        ...Arr.filter(
          read,
          ({ date, meals }) =>
            Arr.isReadonlyArrayNonEmpty(meals) &&
            (ended || oldest === undefined || date >= oldest)
        ),
      ],
      latestDay
    ),
    ended,
    isLoading: Predicate.isTagged(more, "Loading"),
  };
};

/** What a day asked of the person. Nothing before they filled in a profile. */
export const objectiveOf = ({
  body,
  date,
  now,
}: {
  readonly body: BodyState;
  readonly date: string;
  readonly now: number;
}): number | undefined => dayObjectives({ body, dates: [date], now })[date];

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
    : Str.capitalize(
        formatFullReadingDay(atWallClock(date, 12 * 60, time.zone), language)
      );
};
