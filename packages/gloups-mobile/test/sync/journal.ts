// A phone someone is signed in on, over the whole journal in this process.
import * as Domain from "@alchemy.run/domain";
import { TestDevice } from "@effect/ui-native/testing";
import { expect } from "@effect/vitest";
import { keptFor } from "@gloups/client/phone";
import { PhotoServer } from "@gloups/client/photos";
import { Account } from "@gloups/domain/Account/Account.aggregate";
import { GiveHealthConsent } from "@gloups/domain/Account/GiveHealthConsent.command";
import { Body } from "@gloups/domain/Body/Body.aggregate";
import { SaveProfile } from "@gloups/domain/Body/SaveProfile.command";
import { CurrentPerson } from "@gloups/domain/CurrentPerson.context";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { LogMeal } from "@gloups/domain/Day/LogMeal.command";
import { Gloups, GloupsHandlers } from "@gloups/domain/Gloups.model";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import { PersonId } from "@gloups/domain/Person.id";
import { declared, type Food } from "@gloups/domain/rules/meal";
import { Session } from "@gloups/domain/Session.middleware";
import { Silence } from "@gloups/domain/testing/silence";
import { Throttle } from "@gloups/domain/Throttle.middleware";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Predicate from "effect/Predicate";
import * as Rec from "effect/Record";
import * as RpcClientError from "effect/rpc/RpcClientError";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import { LogKnownLive } from "../../src/meals/log-known.ts";
import * as Files from "../../src/native/services/Files.ts";
import * as HealthStore from "../../src/native/services/HealthStore.ts";
import * as Locales from "../../src/native/services/Locales.ts";
import * as Notifications from "../../src/native/services/Notifications.ts";
import * as Widget from "../../src/native/services/Widget.ts";
import { RemindersLive } from "../../src/reminders/Reminders.ts";
import { CONSENT_VERSION } from "../../src/sync/consent.ts";
import * as WaitingPhotos from "../../src/sync/WaitingPhotos.ts";

export const sam = PersonId.make("sam");
export const alex = PersonId.make("alex");

/** Eleven in the morning UTC, which is the same day on every clock a test runs on. */
export const now = Date.UTC(2026, 11, 21, 11);
export const date = "2026-12-21";
export const monday = dayOf(sam, date);

export const rice: Food = declared({
  name: "Rice",
  hidden: false,
  portion: {
    quantity: 100,
    unit: "g",
    grams: 100,
    kcal: 130,
    proteinG: 3,
    carbG: 28,
    fatG: 0,
    fiberG: 1,
    alcoholG: 0,
  },
});

export const logged = (said: Partial<LogMeal> & Pick<LogMeal, "mealId">) =>
  LogMeal.make({
    day: monday,
    eatenAt: now,
    mealType: "lunch",
    source: "manual",
    title: "Rice",
    spread: 0,
    photos: [],
    items: [rice],
    ...said,
  });

/** The whole journal, which knows whoever `person` is. */
export const journal = (person: PersonId = sam) =>
  GloupsApi.layerClientInProcess.pipe(
    Layer.provide([
      Layer.succeed(Session, (effect) =>
        Effect.provideService(effect, CurrentPerson, { personId: person })
      ),
      Layer.succeed(Throttle, (effect) => effect),
    ]),
    Layer.provideMerge(Gloups.layer(GloupsHandlers)),
    Layer.provide([Domain.InMemory, Silence])
  );

/** Someone of 80 kilos who holds their weight. */
export const profiled = (said: Partial<SaveProfile["profile"]> = {}) =>
  Body.use((bodies) =>
    bodies.send(
      SaveProfile.make({
        person: sam,
        profile: {
          activityLevel: "light",
          birthYear: 1990,
          expecting: false,
          goal: "maintain",
          heightCm: 180,
          rateKgPerWeek: 0,
          sex: "male",
          skippedMoments: [],
          targetWeightKg: null,
          timeZone: "UTC",
          weightKg: 80,
          ...said,
        },
      })
    )
  ).pipe(Effect.provideService(CurrentPerson, { personId: sam }));

/** The person agreed to have their health data kept. */
export const agree = Effect.gen(function* () {
  const accounts = yield* Account;
  yield* accounts
    .send(GiveHealthConsent.make({ person: sam, version: CONSENT_VERSION }))
    .pipe(Effect.provideService(CurrentPerson, { personId: sam }));
});

const away = RpcClientError.RpcClientError.make({
  reason: RpcClientError.RpcClientDefect.make({
    message: "away",
    cause: "away",
  }),
});

const late = Domain.ConsistencyTimeout.make({
  key: sam,
  stream: "Day",
  version: 1,
  view: "DaySheet",
});

interface Failure {
  readonly _tag: string;
}
type Call = (...args: readonly unknown[]) => Effect.Effect<unknown, Failure>;
interface View {
  readonly snapshot: Call;
  readonly watch: (
    ...args: readonly unknown[]
  ) => Stream.Stream<unknown, Failure>;
}

/** A network that comes and goes. */
export const makeNetwork = () => ({
  /** The server answers, only not with what was written since. */
  behind: false,
  breaks: false,
  /** What the server does, and nobody hears it did. */
  deaf: new Set<string>(),
  /** What waits for a reply to come back, by name, one at a time. */
  slow: new Map<string, Effect.Effect<void>>(),
  sent: [] as string[],
  up: true,
});
export type Network = ReturnType<typeof makeNetwork>;

/** The journal's client, over that network. */
export const overNetwork = (network: Network) =>
  Layer.effect(
    GloupsApi.Client,
    GloupsApi.Client.useSync((api) => {
      const calls = api as unknown as Readonly<Record<string, Call | View>>;
      const over =
        (name: string, call: Call): Call =>
        (...args) =>
          Effect.suspend(() => {
            network.sent.push(name);

            if (network.breaks) {
              return Effect.die("Internal server error");
            }

            if (!network.up) {
              return away;
            }

            if (network.behind) {
              return Effect.fail(late);
            }

            const slow = network.slow.get(name) ?? Effect.void;
            network.slow.delete(name);

            return call(...args).pipe(
              Effect.tap(() => slow),
              Effect.tap(() => (network.deaf.has(name) ? away : Effect.void))
            );
          });

      return Rec.map(calls, (call, name) =>
        Predicate.isFunction(call)
          ? // A query that answers page by page keeps its other ways to be read.
            Object.assign(over(name, call), call)
          : {
              ...call,
              snapshot: over(`${name}.snapshot`, call.snapshot),
              watch: (...args: readonly unknown[]) =>
                Stream.suspend(() =>
                  network.up ? call.watch(...args) : Stream.fail(away)
                ),
            }
      ) as unknown as typeof api;
    })
  );

/** What the phone holds, and what a test reads of it. */
export const makePhone = Effect.gen(function* () {
  const storage = yield* Layer.build(KeyValueStore.layerMemory);
  const store = Context.get(storage, KeyValueStore.KeyValueStore);
  const files = new Map<string, Uint8Array>();
  const scheduled = new Map<
    string,
    Notifications.Alert | Notifications.Reminder
  >();
  const widget: Widget.TestWidget = {};
  const network = makeNetwork();

  /** The device, which outlives a launch. */
  const device = Layer.mergeAll(
    Layer.succeed(KeyValueStore.KeyValueStore, store),
    Files.layerTest({ entries: files }),
    Locales.layerTest([
      { languageCode: "en", languageTag: "en-GB", regionCode: "GB" },
    ]),
    Notifications.layerTest({ scheduled }),
    Widget.layerTest(widget),
    Layer.succeed(
      PhotoServer,
      PhotoServer.of({ remove: () => Effect.void, save: () => Effect.void })
    )
  );
  const launched = Layer.merge(RemindersLive, WaitingPhotos.layer).pipe(
    Layer.provideMerge(device)
  );

  /** One launch of the app, signed in. */
  const app = (
    health: Layer.Layer<HealthStore.HealthStore> = HealthStore.layerTest(),
    person: PersonId = sam
  ) =>
    keptFor(person).pipe(
      Layer.provideMerge(overNetwork(network)),
      Layer.provideMerge(health),
      Layer.provideMerge(launched)
    );

  return { app, files, launched, network, scheduled, store, widget };
});

/** An app in front, on a clock that starts at `now`. */
export const inFront = Effect.fnUntraced(function* (isInFront: boolean) {
  const device = yield* TestDevice.TestDevice;
  device.setAppState(isInFront ? "active" : "background");
});

export const setClock = TestClock.setTime(now);

/** Expects an effect to answer that. */
export const answers =
  (expected: unknown) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<void, E, R> =>
    Effect.map(effect, (answer) =>
      expect<unknown>(answer).toStrictEqual(expected)
    );

/** Waits for what goes on by itself: the journal answers when it can. */
export const eventually = Effect.fnUntraced(function* <A, E, R>(
  read: Effect.Effect<A, E, R>,
  expected: unknown
) {
  for (let turn = 0; turn < 300; turn += 1) {
    const found = yield* read;

    if (Equal.equals(found, expected)) {
      return;
    }

    yield* TestClock.withLive(Effect.sleep("10 millis"));
  }

  yield* read.pipe(answers(expected));
});

/** Long enough for something to have gone wrong. */
export const aMoment = TestClock.withLive(Effect.sleep("150 millis"));

/** What logs a meal known already, with nobody to give a picture. */
export const logging = LogKnownLive.pipe(
  Layer.provide(
    Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make((request) =>
        Effect.succeed(
          HttpClientResponse.fromWeb(request, new Response("", { status: 404 }))
        )
      )
    )
  )
);
