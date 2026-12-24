// What the person asks of a meal the coach touched. The conversation does not
// say which day holds it, so it is looked up in the months of the journal.
import { Keep } from "@gloups/client/waiting";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { RemoveMeal } from "@gloups/domain/Day/RemoveMeal.command";
import { monthOf } from "@gloups/domain/Journal/Month.id";
import type { PersonId } from "@gloups/domain/Person.id";
import { addDays, dayKey, Instant } from "@gloups/domain/rules/calendar";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";

import { AppRoute } from "../routes.ts";
import { monthsUntil } from "./compass.ts";
import { type Books, daysOf } from "./queries.ts";

export const Errand = Schema.Union([
  Schema.TaggedStruct("Open", { askedAt: Instant, mealId: Schema.String }),
  Schema.TaggedStruct("Undo", {
    askedAt: Instant,
    commandId: Schema.String,
    mealId: Schema.String,
  }),
]);
export type Errand = typeof Errand.Type;

/** How long after it was eaten the coach still logs a meal. */
const TOLD_LATE_DAYS = 6;

/** The months to look in: the latest ones, and those around an older question. */
export const monthsFor = ({
  errands,
  moment,
}: {
  readonly errands: readonly Errand[];
  readonly moment: { readonly date: string; readonly zone: string } | null;
}): string[] =>
  moment === null
    ? []
    : Arr.dedupe([
        ...monthsUntil(moment.date),
        ...Arr.flatMap(errands, ({ askedAt }) => {
          const date = dayKey(askedAt, moment.zone);

          return [monthOf(date), monthOf(addDays(date, -TOLD_LATE_DAYS))];
        }),
      ]);

const run = ({
  date,
  errand,
  person,
}: {
  readonly errand: Errand;
  readonly date: string;
  readonly person: PersonId;
}) =>
  Predicate.isTagged(errand, "Open")
    ? AppRoute.Meal.push({
        params: { id: errand.mealId },
        search: { date },
      }).pipe(Command.asNoop)
    : Keep.make({
        commandId: errand.commandId,
        drafts: [
          {
            write: RemoveMeal.make({
              day: dayOf(person, date),
              mealId: errand.mealId,
            }),
          },
        ],
      }).pipe(
        // Its row tells how it goes, from what waits on this phone.
        Command.match({
          onFailure: () => Component.noop,
          onSuccess: () => Component.noop,
        })
      );

/** What can be done now that these books have come, and what still waits for its day. */
export const errandsOn = ({
  books,
  errands,
  person,
}: {
  readonly books: Books;
  readonly errands: readonly Errand[];
  readonly person: PersonId;
}) => {
  const days = Arr.flatten(Arr.getSomes(daysOf(books)));
  const looked = Arr.map(errands, (errand) => ({
    day: Arr.findFirst(days, ({ meals }) =>
      Arr.some(meals, ({ id }) => id === errand.mealId)
    ),
    errand,
  }));

  return {
    commands: Arr.flatMap(looked, ({ day, errand }) =>
      Option.match(day, {
        onNone: () => [],
        onSome: ({ date }) => [run({ date, errand, person })],
      })
    ),
    errands: Arr.flatMap(looked, ({ day, errand }) =>
      Option.isNone(day) ? [errand] : []
    ),
  };
};
