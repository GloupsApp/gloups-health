// The seven days that can be planned, and which of their moments are asked for.
import type { Slot } from "@gloups/domain/Kitchen/CookingSession";
import { addDays } from "@gloups/domain/rules/calendar";
import type { MealType } from "@gloups/domain/rules/meal";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import { dual } from "effect/Function";
import * as Schema from "effect/Schema";

import { dayName } from "#cards/planned";
import type { Written } from "#i18n/format";
import { t } from "#i18n/index";
import type { Speech } from "#i18n/language";

/** The order a day is read in: the dessert or snack last, after dinner. */
export const DAY_MOMENTS: readonly MealType[] = [
  "breakfast",
  "lunch",
  "dinner",
  "snack",
];

/** The seven days from `today`, on the phone's calendar. */
export const weekFrom = (today: string): readonly string[] =>
  Arr.makeBy(7, (days) => addDays(today, days));

/** Sunday is 0. */
export const weekdayOf = (date: string): number =>
  DateTime.getPartUtc(DateTime.makeUnsafe(date), "weekDay");

/** A day of the week from `today`: "today", "tomorrow", then "Tuesday 10". */
export const dayLabel: Written<string, Speech & { readonly today: string }> =
  dual(2, (date: string, reader: Speech & { readonly today: string }) => {
    if (date === reader.today) {
      return t(reader.language, "planning.days.today");
    }

    return date === addDays(reader.today, 1)
      ? t(reader.language, "planning.days.tomorrow")
      : dayName(date, reader);
  });

/** How the week is cooked. The words are under `planning.week.modes`. */
export const Mode = Schema.Literals(["daily", "batch", "mixed"]);
export type Mode = typeof Mode.Type;

/** As many meals as a batch session: past that, the answer takes too long to write. */
export const MAX_SLOTS = 21;

/** What a session can fill: a breakfast is never boxed. */
export const BoxedMoment = Schema.Literals(["lunch", "dinner", "snack"]);
export type BoxedMoment = typeof BoxedMoment.Type;

/** The way the week was last cooked, kept so that it opens the same next time. */
export const Choices = Schema.Struct({
  mode: Mode,
  /** What a mixed week puts in boxes. */
  mixed: Schema.Array(BoxedMoment),
  inBox: Schema.Boolean,
});
export type Choices = typeof Choices.Type;

/** Mixed: the lunches in boxes and the dinners fresh, the usual split. */
export const usualChoices: Choices = {
  inBox: false,
  mixed: ["lunch"],
  mode: "daily",
};

/** The moments that go in boxes for this way of cooking. */
export const boxedMoments = ({
  mixed,
  mode,
}: Pick<Choices, "mixed" | "mode">): readonly BoxedMoment[] => {
  if (mode === "daily") {
    return [];
  }

  return mode === "batch" ? BoxedMoment.literals : mixed;
};

/** The Sunday to come, today included: the day most people have the two hours. */
export const sundayFrom = (today: string): string =>
  addDays(today, (7 - weekdayOf(today)) % 7);

/** `closed`: behind the clock today, before the cooking day, or a breakfast in a box. */
export type Cell = "on" | "off" | "planned" | "closed";

export const slotKey = ({ date, mealType }: Slot): string =>
  `${date}:${mealType}`;

/** Today, the moments the clock has left behind. */
const PAST: Readonly<Record<MealType, readonly MealType[]>> = {
  breakfast: [],
  dinner: ["breakfast", "lunch"],
  lunch: ["breakfast"],
  snack: ["breakfast", "lunch"],
};

/** Whether the clock has left this moment behind: `moment` is the one it is now. */
export const isBehind = ({
  date,
  mealType,
  moment,
  today,
}: Slot & { readonly moment: MealType; readonly today: string }): boolean =>
  date === today && Arr.contains(PAST[moment], mealType);

interface Table extends Pick<Choices, "mixed" | "mode"> {
  readonly today: string;
  /** The moment it is now. */
  readonly moment: MealType;
  readonly cookDate: string;
  /** What is on the days already, eaten or not. */
  readonly planned: readonly Slot[];
  /** The moments the person usually goes without. */
  readonly skipped: readonly MealType[];
  /** What the person ticked or cleared, by `slotKey`. */
  readonly ticked: Readonly<Record<string, boolean>>;
}

/** What the table says of each moment of the week. */
export const cellIn = ({ mixed, mode, ...table }: Table) => {
  const boxed: readonly MealType[] = boxedMoments({ mixed, mode });
  const planned = new Set(Arr.map(table.planned, slotKey));

  return (slot: Slot): Cell => {
    const { date, mealType } = slot;

    if (planned.has(slotKey(slot))) {
      return "planned";
    }

    const isBeforeCooking =
      Arr.contains(boxed, mealType) && date < table.cookDate;

    if (
      isBehind({ ...slot, moment: table.moment, today: table.today }) ||
      isBeforeCooking ||
      (mode === "batch" && mealType === "breakfast")
    ) {
      return "closed";
    }

    // Lunches and dinners from the start, but for those usually gone without.
    const usual =
      (mealType === "lunch" || mealType === "dinner") &&
      !Arr.contains(table.skipped, mealType);

    return (table.ticked[slotKey(slot)] ?? usual) ? "on" : "off";
  };
};

/** Every moment of the week, day by day. */
export const slotsFrom = (today: string): readonly Slot[] =>
  Arr.flatMap(weekFrom(today), (date) =>
    Arr.map(DAY_MOMENTS, (mealType) => ({ date, mealType }))
  );

/** What a week as ticked asks for, in meals and in boxes. */
export interface Asked {
  readonly mode: Mode;
  readonly boxes: number;
  readonly meals: number;
}

export const isTooMuch = ({ boxes, meals }: Asked): boolean =>
  boxes > MAX_SLOTS || meals > MAX_SLOTS;

/** Whether the week as ticked cannot be asked for yet. */
export const isBlocked = ({
  hasKitchen,
  ...asked
}: Asked & { readonly hasKitchen: boolean }): boolean => {
  const { boxes, meals, mode } = asked;

  if (isTooMuch(asked)) {
    return true;
  }

  const canBox = boxes >= 2 && hasKitchen;

  if (mode === "daily") {
    return meals === 0;
  }

  return mode === "batch" ? !canBox : !canBox || meals === 0;
};
