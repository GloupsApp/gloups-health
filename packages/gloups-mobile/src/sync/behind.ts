import { MaySend, Outbox, type OutboxState } from "@gloups/client/Outbox";
import { shownBody, shownDay } from "@gloups/client/overlay";
import {
  SavedBody,
  SavedCooking,
  SavedDay,
  SavedMe,
  stateOf,
} from "@gloups/client/saved";
import { streamsOf } from "@gloups/client/Write";
import { SetTimeZone } from "@gloups/domain/Body/SetTimeZone.command";
import { DayId, dayOf } from "@gloups/domain/Day/Day.id";
import type { ShoppingItem } from "@gloups/domain/Kitchen/ShoppingItem";
import type { PersonId } from "@gloups/domain/Person.id";
import { isPaid } from "@gloups/domain/rules/billing";
import { daySummary } from "@gloups/domain/rules/day";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FiberMap from "effect/FiberMap";
import { identity } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";

import { phoneZone } from "#native/phone-zone";
import { Widget } from "#native/services/Widget";
import { keepAlertsOf } from "#plans/timer-alerts";
import { Reminders } from "#reminders/Reminders";

import { hasAgreed } from "./consent.ts";
import { HealthMeals, healthMealsLive } from "./HealthMeals.ts";
import {
  HealthReadAtLive,
  healthSyncLive,
  ReadHealthLive,
} from "./HealthSync.ts";
import {
  ForgetLostMealsLive,
  LegacyMealsLive,
  LegacyQueue,
  legacyQueueLive,
  LostMealsLive,
} from "./LegacyQueue.ts";
import { returns, today } from "./moments.ts";
import { widgetDay } from "./widget-day.ts";

interface Options<R> {
  readonly person: PersonId;
  /** The shopping list as the phone shows it, for the reminder of what is missing. */
  readonly shopping: Stream.Stream<readonly ShoppingItem[], never, R>;
}

/** What a sheet holds, saved or fresh. */
const known = <A, E, R>(
  sheet: Stream.Stream<AsyncResult.AsyncResult<A, E>, never, R>
) => sheet.pipe(Stream.map(AsyncResult.value), Stream.filter(Option.isSome));

/**
 * The outbox goes on by itself, once this knows that the person agreed to what
 * is done with what they write. It wakes it then, and when the app or the
 * network is back.
 */
const sending = Effect.fnUntraced(function* (person: PersonId) {
  const outbox = yield* Outbox;
  const legacy = yield* LegacyQueue;
  const maySend = yield* MaySend;
  const agreed = SavedMe.changes({ person }).pipe(
    Stream.filter((me) => me.pipe(AsyncResult.value, Option.isSome)),
    Stream.map(hasAgreed),
    Stream.changes,
    Stream.tap((agrees) => Ref.set(maySend, agrees))
  );
  // The account is always being read: that it is again says who answers.
  const answered = SavedMe.changes({ person }).pipe(
    Stream.map((me) => AsyncResult.isSuccess(me) && !me.waiting),
    Stream.changes,
    Stream.filter(identity)
  );

  yield* answered.pipe(
    Stream.merge(returns),
    Stream.merge(agreed),
    Stream.filterEffect(() => Ref.get(maySend)),
    Stream.runForEach(() => Effect.andThen(outbox.flush, legacy.convert))
  );
});

/** Sends what waits for tomorrow's allowance to whoever has just subscribed. */
const subscribing = Effect.fnUntraced(function* (person: PersonId) {
  const outbox = yield* Outbox;

  yield* known(SavedMe.changes({ person })).pipe(
    Stream.map(({ value }) => value.state),
    Stream.filter(Option.isSome),
    Stream.mapEffect(({ value: { plan } }) =>
      Effect.map(Clock.currentTimeMillis, (now) => isPaid(plan, now))
    ),
    Stream.changes,
    // Whether they already paid says nothing new.
    Stream.drop(1),
    Stream.filter(identity),
    Stream.runForEach(() => outbox.retry)
  );
});

/**
 * Says which clock the person lives by when it is no longer the one their
 * profile has. The server, the coach and an agent cut the days by the profile:
 * abroad, they would log a meal on another day than the phone shows.
 */
const travelling = Effect.fnUntraced(function* (person: PersonId) {
  const outbox = yield* Outbox;

  yield* returns.pipe(
    Stream.switchMap(() =>
      SavedBody.changes({ person }).pipe(
        Stream.filter(AsyncResult.isSuccess),
        // Once with what was saved, then once with what the server says. No
        // more: two phones in two places would answer each other for ever.
        Stream.takeUntil(({ waiting }) => !waiting)
      )
    ),
    Stream.runForEach(
      Effect.fnUntraced(function* ({ value }) {
        const { entries } = yield* outbox.current;
        const { profile } = shownBody({
          entries,
          person,
          sheet: Option.some(value),
        });
        const timeZone = yield* phoneZone;

        if (profile !== null && profile.timeZone !== timeZone) {
          yield* Effect.ignore(
            outbox.add({ write: SetTimeZone.make({ person, timeZone }) })
          );
        }
      })
    )
  );
});

/** The days something the person did on this phone shows on. */
const touched = ({ entries }: OutboxState): DayId[] =>
  Arr.flatMap(entries, ({ draft }) =>
    Arr.flatMap(streamsOf(draft.write), (stream) =>
      Str.startsWith(stream, "Day/")
        ? [DayId.make(Str.slice(stream, "Day/".length))]
        : []
    )
  );

/** The meals the person took off a day on this phone. */
const removed = ({ entries }: OutboxState) =>
  Arr.filter(
    Arr.map(entries, ({ draft }) => draft.write),
    (write) => Predicate.isTagged(write, "RemoveMeal")
  );

/**
 * Keeps in Health the meals of today, and of each day this phone wrote to since
 * it started: those are the meals that change.
 */
const mirroring = Effect.fnUntraced(function* (person: PersonId) {
  const outbox = yield* Outbox;
  const { mirror, suspect } = yield* HealthMeals;
  const followed = yield* FiberMap.make<DayId>();

  const follow = (day: DayId) =>
    SavedDay.changes({ day }).pipe(
      // What was saved may be older than what Health holds.
      Stream.filter(AsyncResult.isSuccess),
      Stream.filter(({ waiting }) => !waiting),
      // Only the last one counts, once the write before is through.
      Stream.buffer({ capacity: 1, strategy: "sliding" }),
      Stream.runForEach(({ value: { state } }) =>
        Option.match(state, {
          onNone: () => Effect.void,
          onSome: (sheet) => mirror(day, sheet),
        })
      )
    );

  // Before the day it was on is followed, which finds it gone.
  const written = outbox.changes.pipe(
    Stream.tap((state) =>
      Effect.forEach(
        removed(state),
        ({ day, mealId }) => suspect(day, mealId),
        { concurrency: 1, discard: true }
      )
    ),
    Stream.map(touched)
  );

  yield* today.pipe(
    Stream.map((date) => [dayOf(person, date)]),
    Stream.merge(written),
    Stream.runForEach(
      Effect.forEach(
        (day) =>
          FiberMap.run(followed, day, follow(day), { onlyIfMissing: true }),
        { concurrency: 1, discard: true }
      )
    )
  );
}, Effect.scoped);

/** Keeps the widget and the reminders to what today shows, waiting writes included. */
const telling = Effect.fnUntraced(function* <R>({
  person,
  shopping,
}: Options<R>) {
  const outbox = yield* Outbox;
  const reminders = yield* Reminders;
  const widget = yield* Widget;

  yield* today.pipe(
    Stream.switchMap((date) =>
      Stream.zipLatestAll(
        Stream.succeed(date),
        known(SavedDay.changes({ day: dayOf(person, date) })),
        known(SavedBody.changes({ person })),
        outbox.changes,
        shopping
      )
    ),
    // A launch tells of all of them at once.
    Stream.debounce("300 millis"),
    Stream.runForEach(
      Effect.fnUntraced(function* ([
        date,
        daySheet,
        bodySheet,
        { entries },
        items,
      ]) {
        const day = shownDay({
          day: dayOf(person, date),
          entries,
          sheet: daySheet,
        });
        const body = shownBody({ entries, person, sheet: bodySheet });
        const now = yield* Clock.currentTimeMillis;

        // Without a profile, the goal would not be theirs.
        if (body.profile !== null) {
          yield* widget.showDay(
            widgetDay({ date, day: daySummary({ body, date, day, now }) })
          );
        }

        yield* reminders.sync({ date, day, shopping: items });
      })
    )
  );
});

/**
 * Has the phone ring for the timers of the session that cooks, whatever became
 * of its alarms, and for none that is gone, whichever screen or phone called it
 * off or began another, and even while this app was closed.
 */
const ringing = (person: PersonId) =>
  SavedCooking.changes({ person }).pipe(
    Stream.map((cooking) => ({
      isFresh: AsyncResult.isSuccess(cooking) && !cooking.waiting,
      session: stateOf(cooking).pipe(Option.getOrNull)?.current ?? null,
    })),
    Stream.changes,
    Stream.runForEach(({ isFresh, session }) =>
      keepAlertsOf({ isFresh, person, session })
    )
  );

/**
 * Everything that goes on behind the screens of whoever is signed in. It lives
 * and ends with the Layer of their session, and is built over it.
 */
export const behindTheScreens = <R>(options: Options<R>) => {
  const { person } = options;

  return Layer.mergeAll(
    // Each on its own: one that breaks must not stop the others.
    sending(person).pipe(Effect.forkScoped, Layer.effectDiscard),
    subscribing(person).pipe(Effect.forkScoped, Layer.effectDiscard),
    mirroring(person).pipe(Effect.forkScoped, Layer.effectDiscard),
    travelling(person).pipe(Effect.forkScoped, Layer.effectDiscard),
    telling(options).pipe(Effect.forkScoped, Layer.effectDiscard),
    ringing(person).pipe(Effect.forkScoped, Layer.effectDiscard)
  ).pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        HealthReadAtLive,
        ReadHealthLive,
        LegacyMealsLive,
        LostMealsLive,
        ForgetLostMealsLive
      )
    ),
    Layer.provideMerge(
      Layer.mergeAll(
        healthMealsLive(person),
        healthSyncLive(person),
        legacyQueueLive(person)
      )
    )
  );
};
