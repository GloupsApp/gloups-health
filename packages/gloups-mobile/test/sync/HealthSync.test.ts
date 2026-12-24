import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import { Body } from "@gloups/domain/Body/Body.aggregate";
import { DAY_MS } from "@gloups/domain/rules/calendar";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as HealthStore from "../../src/native/services/HealthStore.ts";
import { NativeError } from "../../src/native/services/Module.ts";
import { keepHealthPreferences } from "../../src/sync/health-settings.ts";
import { HealthSync, healthSyncLive } from "../../src/sync/HealthSync.ts";
import {
  agree,
  aMoment,
  answers,
  date,
  eventually,
  inFront,
  journal,
  makePhone,
  now,
  sam,
  setClock,
} from "./journal.ts";

const activity = [{ date, activeKcal: 420, steps: 11_200 }];
const weights = [{ at: now - 3_600_000, kg: 74.2 }];

const daysAgo = (since: number) =>
  Effect.map(Clock.currentTimeMillis, (at) => (at - since) / DAY_MS);

/** A watch and a scale, and how far back each was asked to go, in days. */
const watch = (
  over: Partial<HealthStore.HealthStore["Service"]> = {},
  held: HealthStore.TestHealth = { activity, weights: [...weights] }
) => {
  const asked: { days: number[]; weights: number[] } = {
    days: [],
    weights: [],
  };
  const store = Layer.effect(
    HealthStore.HealthStore,
    Effect.gen(function* () {
      const built = yield* Layer.build(HealthStore.layerTest(held));
      const health = Context.get(built, HealthStore.HealthStore);
      return HealthStore.HealthStore.of({
        ...health,
        readActivity: (since) =>
          daysAgo(since).pipe(
            Effect.map((days) => void asked.days.push(days)),
            Effect.andThen(health.readActivity(since))
          ),
        readWeights: (since) =>
          daysAgo(since).pipe(
            Effect.map((days) => void asked.weights.push(days)),
            Effect.andThen(health.readWeights(since))
          ),
        ...over,
      });
    })
  );

  return { asked, store };
};

const connected = "gloups.health.connected";
const lastSync = "gloups.health.lastSync";

const nothing = (status: string) => ({ status, days: 0, weights: 0 });

/** Someone who agreed and connected Health, unless said otherwise. */
const signedIn = Effect.gen(function* () {
  yield* setClock;
  yield* agree;
  const phone = yield* makePhone;
  yield* phone.store.set(connected, "true");

  const launch = (health: Layer.Layer<HealthStore.HealthStore>) =>
    healthSyncLive(sam).pipe(Layer.provideMerge(phone.app(health)));
  const syncs = Effect.sync(
    () => Arr.filter(phone.network.sent, (name) => name === "SyncHealth").length
  );
  /** Until the read of the start has ended. */
  const firstRead = Effect.andThen(
    eventually(phone.store.get(lastSync), "2026-12-21T11:00:00.000Z"),
    aMoment
  );

  return { ...phone, firstRead, launch, syncs };
});

const known = Effect.flatMap(Body, (bodies) =>
  Effect.map(bodies.get(sam), (body) => ({
    activity: body.activity,
    weighIns: body.weighIns,
  }))
);

layer(Layer.merge(journal(), TestDevice.layer("ios")), { buildPerTest: true })(
  "the reading of Health",
  (it) => {
    it.effect("sends what it reads at the start, and remembers when", () =>
      Effect.gen(function* () {
        const { launch, store } = yield* signedIn;
        yield* Effect.gen(function* () {
          yield* eventually(known, {
            activity,
            weighIns: [{ ...weights[0], source: "health" }],
          });
          yield* eventually(store.get(lastSync), "2026-12-21T11:00:00.000Z");
        }).pipe(Effect.provide(launch(watch().store)));
      })
    );

    it.effect("goes back two weeks, and two years for the scale once", () =>
      Effect.gen(function* () {
        const { firstRead, launch } = yield* signedIn;
        const { asked, store } = watch();
        yield* Effect.gen(function* () {
          const { read } = yield* HealthSync;
          // Asked before that, it would only join the read of the start.
          yield* firstRead;
          yield* read({ force: true });
          expect(asked.days).toStrictEqual([14, 14]);
          expect(asked.weights).toStrictEqual([730, 14]);
        }).pipe(Effect.provide(launch(store)));
      })
    );

    it.effect("is quiet for five minutes, whoever comes back", () =>
      Effect.gen(function* () {
        const { firstRead, launch, syncs } = yield* signedIn;
        yield* Effect.gen(function* () {
          const { read } = yield* HealthSync;
          yield* firstRead;

          yield* read({ force: false }).pipe(answers(null));
          yield* TestClock.adjust("4 minutes");
          yield* inFront(false);
          yield* inFront(true);
          yield* aMoment;
          yield* eventually(syncs, 1);

          yield* TestClock.adjust("2 minutes");
          yield* inFront(false);
          yield* inFront(true);
          yield* eventually(syncs, 2);
        }).pipe(Effect.provide(launch(watch().store)));
      })
    );

    it.effect("reads again when the person asks, and says what it sent", () =>
      Effect.gen(function* () {
        const { firstRead, launch, syncs } = yield* signedIn;
        yield* Effect.gen(function* () {
          const { read } = yield* HealthSync;
          yield* firstRead;

          yield* read({ force: true }).pipe(
            answers({
              status: "synced",
              days: 1,
              weights: 1,
            })
          );
          yield* eventually(syncs, 2);
        }).pipe(Effect.provide(launch(watch().store)));
      })
    );

    it.effect("runs once for all who ask while it does", () =>
      Effect.gen(function* () {
        const { launch } = yield* signedIn;
        const answer =
          yield* Deferred.make<readonly HealthStore.DailyActivity[]>();
        let reads = 0;
        const { store } = watch({
          readActivity: () =>
            Effect.suspend(() => {
              reads += 1;

              return Deferred.await(answer);
            }),
        });
        yield* Effect.gen(function* () {
          const { read } = yield* HealthSync;
          yield* eventually(
            Effect.sync(() => reads),
            1
          );
          yield* Effect.all(
            [
              read({ force: true }),
              read({ force: true }),
              Deferred.succeed(answer, activity),
            ],
            { concurrency: "unbounded" }
          );
          expect(reads).toBe(1);
        }).pipe(Effect.provide(launch(store)));
      })
    );

    it.effect("reads for who asks during a read that finds it too soon", () =>
      Effect.gen(function* () {
        const { firstRead, launch } = yield* signedIn;
        const { asked, store } = watch();
        yield* Effect.gen(function* () {
          const { read } = yield* HealthSync;
          yield* firstRead;

          const [quiet, wanted, too] = yield* Effect.all(
            [
              read({ force: false }),
              read({ force: true }),
              read({ force: true }),
            ],
            { concurrency: "unbounded" }
          );
          expect(quiet).toBeNull();
          expect(wanted).toStrictEqual({
            status: "synced",
            days: 1,
            weights: 1,
          });
          expect(too).toStrictEqual(wanted);
          expect(asked.days).toStrictEqual([14, 14]);
        }).pipe(Effect.provide(launch(store)));
      })
    );

    it.effect("reads nothing before the person connected Health", () =>
      Effect.gen(function* () {
        const { launch, store: kept } = yield* signedIn;
        yield* kept.remove(connected);
        const { asked, store } = watch();
        yield* Effect.gen(function* () {
          const { read } = yield* HealthSync;
          yield* read({ force: true }).pipe(answers(nothing("denied")));
          yield* aMoment;
          expect(asked.days).toStrictEqual([]);
        }).pipe(Effect.provide(launch(store)));
      })
    );

    it.effect("reads nothing before they agreed, then reads by itself", () =>
      Effect.gen(function* () {
        yield* setClock;
        const phone = yield* makePhone;
        yield* phone.store.set(connected, "true");
        const { asked, store } = watch();
        yield* Effect.gen(function* () {
          const { read } = yield* HealthSync;
          yield* aMoment;
          yield* read({ force: true }).pipe(answers(null));
          expect(asked.days).toStrictEqual([]);

          yield* agree;
          yield* eventually(
            Effect.sync(() => asked.days.length),
            1
          );
        }).pipe(
          Effect.provide(
            healthSyncLive(sam).pipe(Layer.provideMerge(phone.app(store)))
          )
        );
      })
    );

    it.effect("reads for whoever asks as the app opens", () =>
      Effect.gen(function* () {
        const { launch } = yield* signedIn;
        // Whether they agreed is still on its way from the server.
        yield* HealthSync.use(({ read }) => read({ force: true })).pipe(
          answers({ status: "synced", days: 1, weights: 1 }),
          Effect.provide(launch(watch().store))
        );
      })
    );

    it.effect("reads nothing when nobody can say whether they agreed", () =>
      Effect.gen(function* () {
        const { launch, network } = yield* signedIn;
        network.up = false;
        const { asked, store } = watch();
        yield* HealthSync.use(({ read }) => read({ force: true })).pipe(
          answers(null),
          Effect.provide(launch(store))
        );
        expect(asked.days).toStrictEqual([]);
      })
    );

    it.effect("says so on a phone without Health", () =>
      Effect.gen(function* () {
        const { launch, store, syncs } = yield* signedIn;
        yield* Effect.gen(function* () {
          const { read } = yield* HealthSync;
          yield* read({ force: true }).pipe(answers(nothing("unavailable")));
          yield* eventually(syncs, 0);
          yield* store.get(lastSync).pipe(answers(undefined));
        }).pipe(
          Effect.provide(launch(HealthStore.layerTest({ available: false })))
        );
      })
    );

    it.effect("sends nothing of what is turned off", () =>
      Effect.gen(function* () {
        const { launch, store: kept } = yield* signedIn;
        yield* keepHealthPreferences({
          activity: false,
          steps: true,
          weight: false,
          writeMeals: true,
          writeWeights: true,
        }).pipe(Effect.provideService(KeyValueStore.KeyValueStore, kept));
        const { asked, store } = watch();
        yield* Effect.gen(function* () {
          yield* eventually(known, {
            activity: [{ date, activeKcal: 0, steps: 11_200 }],
            weighIns: [],
          });
          expect(asked.weights).toStrictEqual([]);
          // The scale's past is still to read, once it is turned on.
          yield* kept
            .get("gloups.health.weightsBackfilled")
            .pipe(answers(undefined));
        }).pipe(Effect.provide(launch(store)));
      })
    );

    it.effect("skips the call when Health holds nothing", () =>
      Effect.gen(function* () {
        const { launch, syncs } = yield* signedIn;
        yield* Effect.gen(function* () {
          const { read } = yield* HealthSync;
          yield* read({ force: true }).pipe(
            answers({
              status: "synced",
              days: 0,
              weights: 0,
            })
          );
          yield* eventually(syncs, 0);
        }).pipe(Effect.provide(launch(HealthStore.layerTest())));
      })
    );

    it.effect("lets one impossible figure hold nothing back", () =>
      Effect.gen(function* () {
        const { launch } = yield* signedIn;
        const { store } = watch(
          {},
          { activity, weights: [{ at: now - 7_200_000, kg: 4 }, ...weights] }
        );
        yield* eventually(known, {
          activity,
          weighIns: [{ ...weights[0], source: "health" }],
        }).pipe(Effect.provide(launch(store)));
      })
    );

    it.effect("fails in silence, and tries again at the next return", () =>
      Effect.gen(function* () {
        const { firstRead, launch, network, store } = yield* signedIn;
        yield* Effect.gen(function* () {
          const { read } = yield* HealthSync;
          yield* firstRead;
          const at = yield* store.get(lastSync);
          yield* TestClock.adjust("6 minutes");

          network.up = false;
          yield* read({ force: true }).pipe(answers(nothing("failed")));
          yield* store.get(lastSync).pipe(answers(at));

          network.up = true;
          yield* inFront(false);
          yield* inFront(true);
          yield* eventually(store.get(lastSync), "2026-12-21T11:06:00.000Z");
        }).pipe(Effect.provide(launch(watch().store)));
      })
    );

    it.effect("says that Health refused", () =>
      Effect.gen(function* () {
        const { launch } = yield* signedIn;
        const { store } = watch({
          readActivity: () =>
            Effect.fail(
              NativeError.make({
                module: "CoreModule",
                method: "readActivity",
                cause: "locked",
              })
            ),
        });
        yield* Effect.gen(function* () {
          const { read } = yield* HealthSync;
          yield* read({ force: true }).pipe(answers(nothing("failed")));
        }).pipe(Effect.provide(launch(store)));
      })
    );

    it.effect(
      "follows a workout once a minute, while the app is in front",
      () =>
        Effect.gen(function* () {
          const { firstRead, launch, syncs } = yield* signedIn;
          const moves = yield* Queue.unbounded<void>();
          const { store } = watch({ activityChanges: Stream.fromQueue(moves) });
          yield* Effect.gen(function* () {
            yield* firstRead;

            yield* Queue.offerAll(moves, [undefined, undefined]);
            yield* eventually(syncs, 2);
            yield* Queue.offer(moves, undefined);
            yield* aMoment;
            yield* eventually(syncs, 2);

            yield* TestClock.adjust("61 seconds");
            yield* Queue.offer(moves, undefined);
            yield* eventually(syncs, 3);

            yield* inFront(false);
            yield* TestClock.adjust("61 seconds");
            yield* aMoment;
            yield* Queue.offer(moves, undefined);
            yield* aMoment;
            yield* eventually(syncs, 3);
          }).pipe(Effect.provide(launch(store)));
        })
    );
  }
);
