// A day as a page shows it: its sheet and the body's, as saved or live, and
// over them what the person wrote that the server has not said back yet.
import type { Entry } from "@gloups/client/Outbox";
import { shownBody, shownDay } from "@gloups/client/overlay";
import { SavedBody, SavedDay } from "@gloups/client/saved";
import { Waiting } from "@gloups/client/waiting";
import { dayStream, streamsOf } from "@gloups/client/Write";
import type { BodyState } from "@gloups/domain/Body/Body.state";
import { type DayId, dayOf } from "@gloups/domain/Day/Day.id";
import type { DayState } from "@gloups/domain/Day/Day.state";
import type { PersonId } from "@gloups/domain/Person.id";
import { type DaySummary, daySummary } from "@gloups/domain/rules/day";
import * as Arr from "effect/Array";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import type * as Query from "effect/ui/Query";

interface ReadsPerson {
  readonly reads: { readonly person: PersonId };
}

/** The queries of whoever draws something the person's writes change. */
export const personal = {
  body: {
    query: SavedBody,
    args: ({ reads }: ReadsPerson) => ({ person: reads.person }),
  },
  outbox: { query: Waiting, args: () => ({}) },
};

/** The arguments of a day's sheet, or of none while its date is not known. */
export const sheetOf = ({
  date,
  person,
}: {
  readonly date: string | undefined;
  readonly person: PersonId;
}) => (date === undefined ? undefined : { day: dayOf(person, date) });

/** Why a sheet is not there, or may be out of date. */
export const Trouble = Schema.Literals(["network", "server", "unknown"]);
export type Trouble = typeof Trouble.Type;

type Read = AsyncResult.AsyncResult<unknown, { readonly _tag: string }>;

/** How the last try ended, also while the next one is on its way. */
export const failureOf = (result: Read): Trouble | null => {
  if (!AsyncResult.isFailure(result)) {
    return null;
  }

  // Nobody answered, for all a phone can tell: it has no better name for it.
  return result.cause.pipe(
    Cause.findErrorOption,
    Option.match({
      onNone: () => "unknown",
      onSome: (error) => {
        if (Predicate.isTagged(error, "Unknown")) {
          return "network";
        }

        return Predicate.isTagged(error, "TimedOut") ? "server" : "unknown";
      },
    })
  );
};

/** Null for an answer, and while one is on its way. */
export const troubleOf = (result: Read): Trouble | null =>
  result.waiting ? null : failureOf(result);

interface Asked {
  readonly person: PersonId;
  readonly date: string;
  readonly now: number;
  readonly queries: {
    readonly body: Query.Result<typeof SavedBody>;
    readonly day: Query.Result<typeof SavedDay>;
    readonly outbox: Query.Result<typeof Waiting>;
  };
}

export interface ShownDay {
  readonly body: BodyState;
  readonly day: DayState;
  readonly entries: readonly Entry[];
  readonly summary: DaySummary;
}

interface ReadDay {
  /**
   * Null until all of it was read once, on this phone or from the server, and
   * says who they are: a day without a profile has a goal that is not theirs.
   */
  readonly shown: ShownDay | null;
  /** Why reading ended. With something shown, that may be out of date. */
  readonly trouble: Trouble | null;
  /**
   * What to say once this has lasted: what is shown was saved, and nobody has
   * answered since, or who they are has not come. Null when nothing is awaited.
   */
  readonly awaited: Trouble | null;
}

/** The sheet of a day, none for one nobody could read that something waits on, null otherwise. */
const daySheetOf = (
  day: DayId,
  sheet: Asked["queries"]["day"],
  entries: readonly Entry[]
) =>
  sheet.pipe(
    AsyncResult.value,
    Option.match({
      onNone: () => {
        const isWritten = Arr.some(entries, ({ draft: { write } }) =>
          Arr.contains(streamsOf(write), dayStream(day))
        );

        // Without this a meal logged after a week with no network would show
        // nowhere, and be logged again. Empty, the day would be a lie.
        return AsyncResult.isFailure(sheet) && isWritten ? Option.none() : null;
      },
      onSome: Option.some,
    })
  );

export const readDay = ({
  date,
  now,
  person,
  queries: { body, day, outbox },
}: Asked): ReadDay => {
  const id = dayOf(person, date);
  const trouble = troubleOf(day) ?? troubleOf(body);
  const waiting = day.waiting || body.waiting;
  const read = Option.all({
    body: AsyncResult.value(body),
    outbox: AsyncResult.value(outbox),
  }).pipe(
    Option.map(({ body: bodySheet, outbox: { entries } }) => {
      const sheet = daySheetOf(id, day, entries);

      if (sheet === null) {
        return null;
      }

      const known = shownBody({
        entries,
        person,
        sheet: Option.some(bodySheet),
      });

      if (known.profile === null) {
        return { shown: null };
      }

      const state = {
        body: known,
        day: shownDay({ day: id, entries, sheet }),
      };

      const summary = daySummary({ ...state, date, now });

      return { shown: { ...state, entries, summary } };
    }),
    Option.getOrNull
  );
  const shown = read?.shown ?? null;
  const lasting = () => {
    if (trouble !== null || read === null) {
      return null;
    }

    if (waiting) {
      return "network";
    }

    return shown === null ? "server" : null;
  };

  return { awaited: lasting(), shown, trouble };
};
