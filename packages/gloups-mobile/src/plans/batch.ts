// A cooking session as it is read over, then cooked.
import type {
  CookingSession,
  SessionRequest,
} from "@gloups/domain/Kitchen/CookingSession";
import { dishesFor } from "@gloups/domain/rules/batch";
import * as Arr from "effect/Array";
import { dual } from "effect/Function";
import * as Num from "effect/Number";
import * as Order from "effect/Order";
import * as Str from "effect/String";

import { dateFormat, type Written } from "#i18n/format";
import { t } from "#i18n/index";
import type { Speech } from "#i18n/language";

import { BoxedMoment } from "./week.ts";

type Box = CookingSession["boxes"][number];
export type Recipe = CookingSession["recipes"][number];
export type Step = CookingSession["steps"][number];

/** A lunch box, unless the dish says which: sessions of before did not. */
export const momentOf = ({ mealType }: Pick<Recipe, "mealType">): BoxedMoment =>
  mealType ?? "lunch";

/** The boxes to fill: one of each for everyone at the table. */
export const boxCount = ({
  boxes,
  people,
}: Pick<CookingSession, "boxes" | "people">): number => boxes.length * people;

/** The dishes the server will write for these moments, as it counts them. */
export const dishCount = (slots: SessionRequest["slots"]): number =>
  Num.sumAll(
    Arr.map(BoxedMoment.literals, (moment) =>
      dishesFor(
        moment,
        Arr.filter(slots, ({ mealType }) => mealType === moment).length
      )
    )
  );

const atNoon = (date: string) => Date.parse(`${date}T12:00:00Z`);

/** "mar." in French, "Tue" in English. */
export const shortDay: Written<string, string> = dual(
  2,
  (date: string, locale: string) =>
    dateFormat({ timeZone: "UTC", weekday: "short" }, locale).format(
      atNoon(date)
    )
);

/** "45 min", "2 h", "1 h 30 min". */
export const duration: Written<number, Speech> = dual(
  2,
  (minutes: number, { language }: Speech) => {
    const rest = minutes % 60;

    if (minutes < 60) {
      return `${minutes}\u00A0min`;
    }

    return rest === 0
      ? t(language, "planning.batch.hours", { hours: minutes / 60 })
      : t(language, "planning.batch.hoursMinutes", {
          hours: Math.floor(minutes / 60),
          minutes: rest,
        });
  }
);

/** The days a storage serves, "Mon" or "Mon to Wed", from days in order. */
export const span: Written<readonly string[], Speech> = dual(
  2,
  (dates: readonly string[], { language, locale }: Speech) => {
    const [first] = dates;
    const last = dates.at(-1);

    if (first === undefined || last === undefined) {
      return "";
    }

    return first === last
      ? shortDay(first, locale)
      : t(language, "planning.batch.span", {
          from: shortDay(first, locale),
          to: shortDay(last, locale),
        });
  }
);

/** The days each storage serves, in the order they come. */
export const storageDays = (boxes: readonly Box[]) => {
  const days = (storage: Box["storage"]) =>
    Arr.sort(
      Arr.dedupe(
        Arr.map(
          Arr.filter(boxes, (box) => box.storage === storage),
          ({ date }) => date
        )
      ),
      Order.String
    );

  return { freezer: days("freezer"), fridge: days("fridge") };
};

export interface BoxedDay {
  readonly date: string;
  readonly boxes: readonly (Box & { readonly dish: Recipe })[];
}

/** The days of a session, each with its boxes and what is in them. */
export const boxedDays = ({
  boxes,
  recipes,
}: Pick<CookingSession, "boxes" | "recipes">): readonly BoxedDay[] =>
  Arr.map(Arr.dedupe(Arr.map(boxes, ({ date }) => date)), (date): BoxedDay => ({
    boxes: Arr.flatMap(boxes, (box) => {
      const dish = recipes[box.recipe];

      return box.date === date && dish !== undefined ? [{ ...box, dish }] : [];
    }),
    date,
  }));

/** A run of steps, by their place; `during` when they fill a cooking that goes on by itself. */
interface Run {
  readonly steps: readonly number[];
  readonly during: boolean;
}

/**
 * The steps in runs, in order: those that fill a cooking running on its own
 * make their own group. And when the whole thing is likely to end.
 */
export const timelineOf = (steps: readonly Step[]) => {
  const start = {
    elapsed: 0,
    runs: [] as readonly Run[],
    until: 0,
  };
  const { elapsed, runs, until } = Arr.reduce(steps, start, (so, step, at) => {
    const during = !step.passive && so.elapsed < so.until;
    const last = so.runs.at(-1);
    const joins = last !== undefined && last.during === during;

    return {
      elapsed: step.passive ? so.elapsed : so.elapsed + step.minutes,
      runs: joins
        ? [...so.runs.slice(0, -1), { during, steps: [...last.steps, at] }]
        : [...so.runs, { during, steps: [at] }],
      until: step.passive
        ? Math.max(so.until, so.elapsed + step.minutes)
        : so.until,
    };
  });

  return { minutes: Math.max(elapsed, until), runs };
};

/** What is left of a timer: "12:05". */
export const countdown = (ms: number): string => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));

  return `${Math.floor(seconds / 60)}:${Str.padStart(String(seconds % 60), 2, "0")}`;
};
