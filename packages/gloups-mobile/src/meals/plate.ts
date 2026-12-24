// What a page shows of a meal it asked the model about: read off the day and
// the outbox each time, so leaving and coming back finds the same thing.
import type { Entry, OutboxState } from "@gloups/client/Outbox";
import type { AskEstimate } from "@gloups/domain/Day/AskEstimate.command";
import type { DayState } from "@gloups/domain/Day/Day.state";
import type { DayMeal } from "@gloups/domain/Day/Meal";
import type { Aim, ReadingFailure } from "@gloups/domain/Day/Reading";
import type { Food } from "@gloups/domain/rules/meal";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";

/** Each way a question can end without a meal. */
export type Trouble =
  /** No analysis is left, and the question was given up. */
  | "quota"
  /** The same, and the question waits for the next ones. */
  | "tomorrow"
  | "unreadable"
  | "nofood"
  | "unavailable"
  /** Everybody's free answers of the day are spent. */
  | "usedUp"
  | "queued"
  | "error";

const FAILED: Readonly<Record<ReadingFailure, Trouble>> = {
  // Of a meal that was there, never of a new one: `rereadOf` tells it.
  changed: "error",
  no_food: "nofood",
  unavailable: "unavailable",
  unreadable: "unreadable",
  used_up: "usedUp",
};

export type Plate =
  | { readonly _tag: "Meal"; readonly meal: DayMeal }
  | {
      readonly _tag: "Reading";
      readonly aim: Aim;
      readonly foods: readonly Food[];
    }
  | {
      readonly _tag: "Trouble";
      readonly kind: Trouble;
      readonly aim: Aim;
      readonly eatenAt: number;
      /** The reading that failed, null when the server never had the question. */
      readonly readingId: string | null;
      /** The write that waits, when one does. */
      readonly commandId: string | null;
      /** Its photo never reached the server, or was taken back: nobody has it. */
      readonly isPhotoLost: boolean;
    }
  /** Neither the day nor the outbox knows of it. */
  | { readonly _tag: "Absent" };

interface Asked {
  readonly day: DayState;
  readonly outbox: Pick<OutboxState, "dropped" | "entries">;
  readonly mealId: string;
  /** Whether the server answers. */
  readonly online: boolean;
  readonly now: number;
}

type Ask = Entry & { readonly draft: { readonly write: AskEstimate } };

const isNew = Predicate.isTagged("NewMeal");

/** The questions about a meal: about a new one, or about one that is there. */
const isAsk =
  ({ mealId, news }: { readonly mealId: string; readonly news: boolean }) =>
  (entry: Entry): entry is Ask => {
    const { write } = entry.draft;

    return (
      Predicate.isTagged(write, "AskEstimate") &&
      write.mealId === mealId &&
      isNew(write.aim) === news
    );
  };

/** What holds back a question the server has not taken, null when it is on its way. */
const heldBy = (
  { tries, waitsUntil }: Entry,
  { now, online }: Pick<Asked, "now" | "online">
): Extract<Trouble, "error" | "queued" | "tomorrow"> | null => {
  if (waitsUntil !== null && waitsUntil > now) {
    // The server broke on it, or said that nothing is left until then.
    return tries > 0 ? "error" : "tomorrow";
  }

  return online ? null : "queued";
};

/** The last question about it that still waits. */
const waitingAsk = (
  { mealId, outbox }: Asked,
  news: boolean
): Option.Option<Ask> =>
  Arr.findLast(outbox.entries, isAsk({ mealId, news })).pipe(
    Option.filter(({ committed }) => committed === null)
  );

const readingOf = ({ day, mealId }: Asked, news: boolean) =>
  Arr.findLast(
    day.reading,
    (one) => one.mealId === mealId && isNew(one.aim) === news
  );

/** What there is to show of a meal asked for under this name. */
export const plateOf = (asked: Asked): Plate => {
  const { day, mealId, outbox } = asked;
  const meal = Arr.findFirst(day.meals, ({ id }) => id === mealId);

  if (Option.isSome(meal)) {
    return { _tag: "Meal", meal: meal.value };
  }

  const ask = waitingAsk(asked, true);

  if (Option.isSome(ask)) {
    const { commandId, draft } = ask.value;
    const { aim, eatenAt } = draft.write;
    const kind = heldBy(ask.value, asked);

    return kind === null
      ? { _tag: "Reading", aim, foods: [] }
      : {
          _tag: "Trouble",
          aim,
          commandId,
          eatenAt,
          isPhotoLost: false,
          kind,
          readingId: null,
        };
  }

  const reading = readingOf(asked, true);

  if (Option.isSome(reading)) {
    const { aim, eatenAt, failed, foods, id } = reading.value;

    return failed === null
      ? { _tag: "Reading", aim, foods }
      : {
          _tag: "Trouble",
          aim,
          commandId: null,
          eatenAt,
          isPhotoLost: false,
          kind: FAILED[failed],
          readingId: id,
        };
  }

  const dropped = Arr.map(outbox.dropped, ({ entry }) => entry);

  return Option.match(Arr.findLast(dropped, isAsk({ mealId, news: true })), {
    onNone: (): Plate => ({ _tag: "Absent" }),
    onSome: ({ draft, sent }) => ({
      _tag: "Trouble",
      aim: draft.write.aim,
      commandId: null,
      eatenAt: draft.write.eatenAt,
      // It goes before the question. The outbox takes it back with one that
      // was refused, and leaves it with one the server only broke on.
      isPhotoLost: "photo" in draft && !sent,
      kind: "error",
      readingId: null,
    }),
  });
};

/** A question about a meal that is there, on its way or ended with nothing. */
export const Reread = Schema.Struct({
  /** For foods to add, or a correction of the whole. */
  kind: Schema.Literals(["foods", "whole"]),
  /** What was written. */
  says: Schema.String,
  state: Schema.Literals([
    "going",
    "failed",
    "quota",
    /** Everybody's free answers of the day are spent. */
    "usedUp",
    /** The person changed the meal meanwhile, and their change stands. */
    "changed",
  ]),
  /** What to let go of once an end is told: the write, or the reading. */
  commandId: Schema.NullOr(Schema.String),
  readingId: Schema.NullOr(Schema.String),
});
export type Reread = typeof Reread.Type;

const saidIn = (aim: Aim): Pick<Reread, "kind" | "says"> => ({
  kind: Predicate.isTagged(aim, "MoreFoods") ? "foods" : "whole",
  says: isNew(aim) ? "" : aim.text,
});

const endOf = (failed: ReadingFailure | null): Reread["state"] => {
  switch (failed) {
    case null: {
      return "going";
    }
    case "changed": {
      return "changed";
    }
    case "used_up": {
      return "usedUp";
    }
    default: {
      return "failed";
    }
  }
};

/** The question about a meal that is there, null when there is none. */
export const rereadOf = (asked: Asked): Reread | null => {
  const ask = waitingAsk(asked, false);

  if (Option.isSome(ask)) {
    const { commandId, draft } = ask.value;
    const held = heldBy(ask.value, asked);
    const said = saidIn(draft.write.aim);

    // One that waits for a network is on its way: it lands by itself.
    return held === null || held === "queued"
      ? { ...said, commandId, readingId: null, state: "going" }
      : {
          ...said,
          commandId,
          readingId: null,
          state: held === "tomorrow" ? "quota" : "failed",
        };
  }

  return Option.match(readingOf(asked, false), {
    onNone: () => null,
    onSome: ({ aim, failed, id }) => ({
      ...saidIn(aim),
      commandId: null,
      readingId: id,
      state: endOf(failed),
    }),
  });
};
