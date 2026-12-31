import { GloupsUI } from "@gloups/client/GloupsUI";
import { shownBody } from "@gloups/client/overlay";
import {
  SavedBody,
  SavedHabits,
  SavedMonth,
  stateOf,
} from "@gloups/client/saved";
import { entriesOf, Waiting } from "@gloups/client/waiting";
import type { BodyState } from "@gloups/domain/Body/Body.state";
import { noHabits } from "@gloups/domain/Journal/Habits.state";
import {
  type MonthId,
  monthIdOf,
  monthOf,
} from "@gloups/domain/Journal/Month.id";
import { PersonId } from "@gloups/domain/Person.id";
import { timeZoneOf, WeighIn } from "@gloups/domain/rules/body";
import { addDays, DAY_MS, dayKey, utcDay } from "@gloups/domain/rules/calendar";
import { usualActivity } from "@gloups/domain/rules/nutrition";
import { type Profile, profileBudget } from "@gloups/domain/rules/profile";
import {
  progressReport,
  REPORT_LOOKBACK_DAYS,
} from "@gloups/domain/rules/progress-report";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import { flow, pipe } from "effect/Function";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Command from "effect/ui/Command";
import * as Query from "effect/ui/Query";

import { failureOf, Trouble } from "#days/day";
import { today } from "#sync/moments";

import { Report } from "../progress.ts";

/** What the person aims for on an ordinary day, in grams. */
export const Targets = Schema.Struct({
  proteinG: Schema.Finite,
  carbG: Schema.Finite,
  fatG: Schema.Finite,
  fiberG: Schema.Finite,
});
export type Targets = typeof Targets.Type;

/** How far back the readings are listed. The curve goes back to the start. */
const LISTED_MS = 365 * DAY_MS;
/** How long before asking again for what could not be read. */
const AGAIN = "5 seconds";

/** The months the report reads, whichever clock the person lives by. */
const monthsOf = (person: PersonId, now: number): readonly MonthId[] =>
  pipe(
    Arr.makeBy(REPORT_LOOKBACK_DAYS + 3, (back) =>
      monthOf(addDays(utcDay(now), 1 - back))
    ),
    Arr.dedupe,
    Arr.map((month) => monthIdOf(person, month))
  );

interface Followed<Args, A, E, R> {
  readonly changes: (
    args: Args
  ) => Stream.Stream<AsyncResult.AsyncResult<A, E>, never, R>;
  readonly invalidate: (args: Args) => Effect.Effect<void, never, Query.Cache>;
}

/** All that is known of a sheet, which is asked for again while it cannot be read. */
const known = <Args, A, E, R>(query: Followed<Args, A, E, R>, args: Args) => {
  const again = query
    .invalidate(args)
    .pipe(Effect.delay(AGAIN), Stream.fromEffectDrain);

  return query.changes(args).pipe(
    Stream.filter((result) => !AsyncResult.isInitial(result)),
    Stream.switchMap((result) => {
      const said = Stream.succeed(result);

      return AsyncResult.isFailure(result) && !result.waiting
        ? Stream.concat(said, again)
        : said;
    })
  );
};

/**
 * Why the sheets are of an earlier visit, null when they are not. One with
 * something to show only waits while the network is away.
 */
const staleOf = (
  sheets: readonly Parameters<typeof failureOf>[0][]
): Trouble | null =>
  Option.getOrElse(
    Arr.findFirst(sheets, flow(failureOf, Option.fromNullOr)),
    () => (Arr.some(sheets, ({ waiting }) => waiting) ? "network" : null)
  );

const targetsOf = (body: BodyState, profile: Profile, now: number): Targets => {
  const { activity, adjustKcal } = body;
  const date = dayKey(now, timeZoneOf(body));
  const { carbG, fatG, fiberG, proteinG } = profileBudget({
    adjustKcal,
    now,
    profile,
    usualMovingKcal: usualActivity(activity, date).usualKcal,
  });

  return { carbG, fatG, fiberG, proteinG };
};

const newestFirst = Order.mapInput(
  Order.flip(Order.Number),
  ({ at }: WeighIn) => at
);

const Told = Schema.Struct({
  report: Report,
  /** When it was worked out: dates far from it are written with their year. */
  now: Schema.Int,
  /** A year of them, newest first. */
  weighIns: Schema.Array(WeighIn),
  targets: Targets,
});

/**
 * The progress page, worked out on the phone from the journal: a weight typed
 * with no network moves it at once. It never fails, and asks again by itself.
 */
export class ReadProgress extends Query.StreamService<ReadProgress>()(
  "weights/ReadProgress",
  {
    args: { person: PersonId },
    success: Schema.Struct({
      /** Null until the phone knows who they are, and what they weigh. */
      told: Schema.NullOr(Told),
      /** Why it is as of an earlier visit. Null when it is as of now. */
      trouble: Schema.NullOr(Trouble),
    }),
  }
) {}

export const ReadProgressLive = ReadProgress.toLayer(({ person }) =>
  today.pipe(
    Stream.mapEffect(() => Clock.currentTimeMillis),
    Stream.switchMap((now) =>
      Stream.zipLatestAll(
        known(SavedBody, { person }),
        known(SavedHabits, { person }),
        Waiting.changes({}),
        Stream.zipLatestAll(
          ...Arr.map(monthsOf(person, now), (month) =>
            known(SavedMonth, { month })
          )
        )
      ).pipe(
        Stream.map(([bodySheet, habitSheet, outbox, monthSheets]) => {
          const trouble = staleOf([bodySheet, habitSheet, ...monthSheets]);
          const sheet = AsyncResult.value(bodySheet);
          // A month this phone never read, as one that begins with no
          // network, is empty until it can be: the weights are all here.
          const months = Arr.getSomes(Arr.map(monthSheets, AsyncResult.value));

          const body = shownBody({
            entries: entriesOf(outbox),
            person,
            sheet,
          });

          // Without a profile, the goal of each day would not be theirs.
          if (body.profile === null) {
            return { told: null, trouble };
          }

          // Only the line on corrections reads them: without them it stays out.
          const { fixes } = habitSheet.pipe(
            stateOf,
            Option.getOrElse(() => noHabits)
          );

          return {
            trouble,
            told: {
              now,
              report: progressReport({
                body,
                days: Arr.flatMap(months, ({ state }) =>
                  Option.match(state, {
                    onNone: () => [],
                    onSome: ({ days }) => days,
                  })
                ),
                now,
                portionFixes: fixes,
              }),
              targets: targetsOf(body, body.profile, now),
              weighIns: Arr.sort(
                Arr.filter(body.weighIns, ({ at }) => at >= now - LISTED_MS),
                newestFirst
              ),
            },
          };
        })
      )
    )
  )
);

/** Reads it all again, with what each sheet follows, for someone who asks. */
export class Refresh extends Command.Service<Refresh>()("weights/Refresh", {
  success: Schema.Void,
  invalidates: () => [
    GloupsUI.BodySheet,
    GloupsUI.Habits,
    GloupsUI.MonthBook,
    SavedBody,
    SavedHabits,
    SavedMonth,
  ],
}) {}

export const RefreshLive = Refresh.toLayer(() => Effect.void);
