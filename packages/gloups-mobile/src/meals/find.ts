import type { OutboxState } from "@gloups/client/Outbox";
import { shownDay } from "@gloups/client/overlay";
import type { DayId } from "@gloups/domain/Day/Day.id";
import { type DayState, emptyDay } from "@gloups/domain/Day/Day.state";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import { type Plate, plateOf, type Reread, rereadOf } from "./plate.ts";
import { answers, outboxOf } from "./saved.ts";

interface DayResult<E> {
  readonly args: { readonly day: DayId };
  readonly result: AsyncResult.AsyncResult<
    { readonly state: Option.Option<DayState>; readonly cursor: number },
    E
  >;
}

/** What there is of a meal, and the day it was found on. */
export interface Sought {
  readonly plate: Plate;
  /** Null when no day has it. */
  readonly day: DayId | null;
  /** All of that day. */
  readonly state: DayState;
  readonly reread: Reread | null;
  /** Why nothing is found: it is still looked for, it is gone, or nobody could say. */
  readonly absence: "gone" | "looking" | "unread";
}

const absenceOf = <E>(
  days: readonly DayResult<E>[],
  online: boolean
): Sought["absence"] => {
  if (Arr.isReadonlyArrayEmpty(days)) {
    return "looking";
  }

  if (Arr.every(days, ({ result }) => answers(result))) {
    return "gone";
  }

  // What was saved may be older than the meal.
  const isRead = ({ result }: DayResult<E>) =>
    online && !AsyncResult.isFailure(result);

  return Arr.every(days, isRead) ? "looking" : "unread";
};

/**
 * Looks for a meal on the days it may be on. One that moves is on two of them:
 * it is found on the other as soon as it leaves the first.
 */
export const seek = <E, E2>({
  days,
  mealId,
  now,
  online,
  outbox,
}: {
  readonly days: readonly DayResult<E>[];
  readonly mealId: string;
  readonly now: number;
  readonly online: boolean;
  readonly outbox: AsyncResult.AsyncResult<OutboxState, E2>;
}): Sought => {
  const waiting = outboxOf(outbox);
  const looked = Arr.map(days, ({ args, result }) => {
    const asked = {
      day: shownDay({
        day: args.day,
        entries: waiting.entries,
        sheet: AsyncResult.value(result),
      }),
      mealId,
      now,
      online,
      outbox: waiting,
    };

    return {
      day: args.day,
      plate: plateOf(asked),
      reread: rereadOf(asked),
      state: asked.day,
    };
  });
  const isMeal = ({ plate }: (typeof looked)[number]) =>
    Predicate.isTagged(plate, "Meal");
  const isSomething = ({ plate }: (typeof looked)[number]) =>
    !Predicate.isTagged(plate, "Absent");

  return Arr.findFirst(looked, isMeal).pipe(
    Option.orElse(() => Arr.findFirst(looked, isSomething)),
    Option.match({
      onNone: (): Sought => ({
        absence: absenceOf(days, online),
        day: null,
        plate: { _tag: "Absent" },
        reread: null,
        state: emptyDay,
      }),
      onSome: (one) => ({ ...one, absence: "looking" }),
    })
  );
};
