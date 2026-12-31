import { describe, expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as KeyValueStore from "effect/persistence/KeyValueStore";

import * as HealthStore from "../../src/native/services/HealthStore.ts";
import * as Storage from "../../src/native/services/Storage.ts";
import {
  connectHealth,
  healthPreferences,
  isHealthConnected,
  keepHealthPreferences,
} from "../../src/sync/health-settings.ts";
import { answers } from "./journal.ts";

const everything = {
  activity: true,
  steps: true,
  weight: true,
  writeMeals: true,
  writeWeights: true,
};

const keep = (key: string, value: string) =>
  Effect.flatMap(KeyValueStore.KeyValueStore, (store) => store.set(key, value));

layer(Storage.layerMemory, { buildPerTest: true })(
  "what the phone remembers of Health",
  (it) => {
    describe("the preferences", () => {
      it.effect("start with everything on", () =>
        healthPreferences.pipe(answers(everything))
      );

      it.effect("are read back as they were kept", () =>
        Effect.gen(function* () {
          const chosen = { ...everything, weight: false };
          yield* keepHealthPreferences(chosen);
          yield* healthPreferences.pipe(answers(chosen));
        })
      );

      it.effect("are on where an earlier build stored nothing", () =>
        Effect.gen(function* () {
          yield* keep("gloups.healthPreferences", '{"weight":false}');
          yield* healthPreferences.pipe(
            answers({
              ...everything,
              weight: false,
            })
          );
        })
      );

      it.effect("are all on when nobody can read them", () =>
        Effect.gen(function* () {
          yield* keep("gloups.healthPreferences", "{not json");
          yield* healthPreferences.pipe(answers(everything));
        })
      );
    });

    describe("the connection", () => {
      it.effect("is remembered after a yes, so Health may be read", () =>
        Effect.gen(function* () {
          const before = yield* isHealthConnected;
          const answer = yield* connectHealth;
          const after = yield* isHealthConnected;

          expect([before, answer, after]).toStrictEqual([false, true, true]);
        }).pipe(Effect.provide(HealthStore.layerTest()))
      );

      it.effect("is not, on a phone without Health", () =>
        Effect.gen(function* () {
          const answer = yield* connectHealth;
          const after = yield* isHealthConnected;

          expect([answer, after]).toStrictEqual([false, false]);
        }).pipe(Effect.provide(HealthStore.layerTest({ available: false })))
      );

      it.effect(
        "counts a read made by a build that remembered nothing else",
        () =>
          Effect.gen(function* () {
            yield* keep("gloups.health.lastSync", "2026-12-20T10:00:00.000Z");
            yield* isHealthConnected.pipe(answers(true));
          })
      );
    });
  }
);
