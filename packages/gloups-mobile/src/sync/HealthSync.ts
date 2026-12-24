import { SavedMe, stateOf } from "@gloups/client/saved";
import { SyncHealth } from "@gloups/domain/Body/SyncHealth.command";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import type { PersonId } from "@gloups/domain/Person.id";
import { DAY_MS } from "@gloups/domain/rules/calendar";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import { identity } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as SynchronizedRef from "effect/SynchronizedRef";
import * as Command from "effect/ui/Command";
import * as Query from "effect/ui/Query";

import { HealthStore } from "#native/services/HealthStore";

import { CONSENT_VERSION } from "./consent.ts";
import {
  healthPreferences,
  isHealthConnected,
  keepLastHealthRead,
  keepWeightsBackfilled,
  lastHealthRead,
  weightsBackfilled,
} from "./health-settings.ts";
import { inFront, returns } from "./moments.ts";

/** Today's budget needs two weeks, not a year of history on each launch. */
const WINDOW_MS = 14 * DAY_MS;
/** How far back the scale is read once, so the curve starts before the app did. */
const SCALE_WINDOW_MS = 730 * DAY_MS;
/** Reading Health costs battery, so a quick return does not read again. */
const QUIET_MS = Duration.toMillis("5 minutes");

const HealthRead = Schema.Struct({
  status: Schema.Literals(["synced", "unavailable", "denied", "failed"]),
  /** What was sent, whether or not the journal knew it. */
  days: Schema.Int,
  weights: Schema.Int,
});
type HealthRead = typeof HealthRead.Type;

const nothing = (status: HealthRead["status"]): HealthRead => ({
  status,
  days: 0,
  weights: 0,
});

const { activity: Days, weights: Weights } = SyncHealth.fields;
const isDay = Schema.is(Days.value);
const isWeight = Schema.is(Weights.value);

/** Whether the person agreed to this version of the words, as far as the phone knows. */
const hasAgreed = (
  me: AsyncResult.AsyncResult<typeof SavedMe.success.Type, unknown>
): boolean =>
  stateOf(me).pipe(
    Option.exists(({ consent }) => consent?.version === CONSENT_VERSION)
  );

/**
 * What the phone knows of the account, once it knows: as the app opens it is
 * still on its way. Nothing when nobody can say.
 */
const accountOf = (person: PersonId) =>
  SavedMe.changes({ person }).pipe(
    Stream.filter(
      (me) =>
        me.pipe(AsyncResult.value, Option.isSome) ||
        (AsyncResult.isFailure(me) && !me.waiting)
    ),
    Stream.runHead,
    Effect.timeoutOption("30 seconds"),
    Effect.map(Option.flatten)
  );

/** Reads Health behind the screens, and sends the journal what it holds. */
export class HealthSync extends Context.Service<
  HealthSync,
  {
    /**
     * Reads Health now, or joins the read under way. It never fails, since
     * nobody asked for most of them. Null when there was nothing to do: the
     * last read is recent and `force` is false, or the person has not agreed.
     */
    readonly read: (options: {
      readonly force: boolean;
    }) => Effect.Effect<HealthRead | null>;
    /** When it was last read: now, then after each read. */
    readonly readAt: Stream.Stream<number | null>;
  }
>()("@gloups/mobile/sync/HealthSync") {}

export const healthSyncLive = (person: PersonId) =>
  Layer.effect(
    HealthSync,
    Effect.gen(function* () {
      const api = yield* GloupsApi.Client;
      const health = yield* HealthStore;
      const context = yield* Effect.context<
        KeyValueStore.KeyValueStore | Query.Cache | SavedMe
      >();
      const scope = yield* Effect.scope;
      const readAt = yield* Effect.flatMap(
        lastHealthRead,
        SubscriptionRef.make
      );

      const send = Effect.fnUntraced(function* (now: number) {
        const wants = yield* healthPreferences;
        const backfill = wants.weight && !(yield* weightsBackfilled);
        // What is off never leaves the phone.
        const { activity, weights } = yield* Effect.all(
          {
            activity:
              wants.activity || wants.steps
                ? health.readActivity(now - WINDOW_MS)
                : Effect.succeed([]),
            weights: wants.weight
              ? health.readWeights(
                  now - (backfill ? SCALE_WINDOW_MS : WINDOW_MS)
                )
              : Effect.succeed([]),
          },
          { concurrency: 2 }
        );
        // One figure no one can have must not hold back all the others.
        const known = SyncHealth.make({
          person,
          activity: Arr.filter(
            Arr.map(activity, ({ activeKcal, date, steps }) => ({
              date,
              activeKcal: wants.activity ? activeKcal : 0,
              steps: wants.steps ? steps : 0,
            })),
            isDay
          ),
          weights: Arr.filter(weights, isWeight),
        });

        if (known.activity.length > 0 || known.weights.length > 0) {
          yield* api.SyncHealth(known).pipe(Effect.timeout("30 seconds"));
        }

        yield* keepLastHealthRead(now);

        if (backfill) {
          yield* keepWeightsBackfilled;
        }

        yield* SubscriptionRef.set(readAt, now);

        return {
          status: "synced",
          days: known.activity.length,
          weights: known.weights.length,
        } satisfies HealthRead;
      });

      const readNow = Effect.fn("HealthSync.read")(function* (force: boolean) {
        if (!(yield* isHealthConnected)) {
          return nothing("denied");
        }

        const me = yield* accountOf(person);

        if (!Option.exists(me, hasAgreed)) {
          return null;
        }

        const now = yield* Clock.currentTimeMillis;
        const previous = yield* SubscriptionRef.get(readAt);

        // A clock put back leaves a last read to come, which must not hold.
        if (
          !force &&
          previous !== null &&
          now >= previous &&
          now - previous < QUIET_MS
        ) {
          return null;
        }

        if (!(yield* health.isAvailable)) {
          return nothing("unavailable");
        }

        return yield* send(now).pipe(
          Effect.catchCause(() => Effect.succeed(nothing("failed")))
        );
      });

      interface Reading {
        readonly fiber: Fiber.Fiber<HealthRead | null>;
        readonly isForced: boolean;
      }
      const running = yield* SynchronizedRef.make<Reading | null>(null);
      /** The read under way, or one that begins. */
      const reading = (force: boolean) =>
        SynchronizedRef.modifyEffect(running, (before) =>
          (before !== null && before.fiber.pollUnsafe() === undefined
            ? Effect.succeed(before)
            : readNow(force).pipe(
                Effect.forkIn(scope),
                Effect.map((fiber): Reading => ({ fiber, isForced: force }))
              )
          ).pipe(Effect.map((one) => [one, one]))
        );
      const read = Effect.fnUntraced(function* ({
        force,
      }: {
        readonly force: boolean;
      }) {
        for (;;) {
          const { fiber, isForced } = yield* reading(force);
          const answer = yield* Fiber.join(fiber);

          // One that nobody asked for may have found it too soon to read.
          if (answer !== null || isForced || !force) {
            return answer;
          }
        }
      }, Effect.provideContext(context));

      const agreed = SavedMe.changes({ person }).pipe(
        Stream.map(hasAgreed),
        Stream.changes,
        Stream.filter(identity)
      );

      /** A workout is told by the dozen: one read a minute follows it. */
      const movements = inFront.pipe(
        Stream.switchMap((isInFront) =>
          isInFront
            ? Stream.catchCause(health.activityChanges, () => Stream.empty)
            : Stream.empty
        ),
        Stream.rechunk(1),
        Stream.throttle({
          cost: Arr.length,
          duration: "1 minute",
          strategy: "enforce",
          units: 1,
        })
      );

      yield* agreed.pipe(
        Stream.merge(returns),
        Stream.runForEach(() => read({ force: false })),
        Effect.forkScoped
      );
      yield* movements.pipe(
        Stream.runForEach(() => read({ force: true })),
        Effect.forkScoped
      );

      return HealthSync.of({
        read,
        readAt: SubscriptionRef.changes(readAt),
      });
    })
  );

/** When Health was last read, for the screens that say it. */
export class HealthReadAt extends Query.StreamService<HealthReadAt>()(
  "sync/HealthReadAt",
  { success: Schema.NullOr(Schema.Int) }
) {}

export const HealthReadAtLive = HealthReadAt.toLayer(
  Effect.map(
    HealthSync,
    ({ readAt }) =>
      () =>
        readAt
  )
);

/** Reads Health because the person asked for it. */
export class ReadHealth extends Command.Service<ReadHealth>()(
  "sync/ReadHealth",
  { success: Schema.NullOr(HealthRead) }
) {}

export const ReadHealthLive = ReadHealth.toLayer(
  Effect.map(
    HealthSync,
    ({ read }) =>
      () =>
        read({ force: true })
  )
);
