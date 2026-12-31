// Nitro makes a new native object each time it is asked for one, and each keeps
// to itself the queries it started. These objects do the same.
import * as Native from "@effect/ui-native/Native";
import { expect, it } from "@effect/vitest";
import { eventually, settled } from "@gloups/domain/testing/turns";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Num from "effect/Number";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";
import { afterEach, vi } from "vitest";

import * as HealthStore from "../src/native/services/HealthStore.ts";

/** Every query Health runs, by the id its object gave it. */
const running = new Map<string, () => void>();

const coreModule = () => {
  const own = new Set<string>();

  return {
    subscribeToObserverQuery: (_type: string, onChange: () => void): string => {
      const id = `query-${running.size}`;
      own.add(id);
      running.set(id, onChange);
      // HealthKit calls once as the query is set up.
      onChange();

      return id;
    },
    unsubscribeQuery: (id: string): boolean =>
      own.delete(id) && running.delete(id),
  };
};

vi.stubGlobal("NitroModulesProxy", { createHybridObject: coreModule });

const iphone = Layer.succeed(Native.Device, {
  blur: () => {},
  color: (color) => color,
  module: () => ({ install: () => {} }),
  on: () => () => {},
  os: "ios",
});

/** Health learns of a movement. */
const moves = Effect.andThen(
  Effect.sync(() => {
    for (const onChange of running.values()) {
      onChange();
    }
  }),
  Effect.yieldNow
);

afterEach(() => {
  running.clear();
});

const watching = Effect.fnUntraced(function* (told: Ref.Ref<number>) {
  const { activityChanges } = yield* HealthStore.HealthStore;
  const fiber = yield* activityChanges.pipe(
    Stream.runForEach(() => Ref.update(told, Num.increment)),
    Effect.forkChild({ startImmediately: true })
  );
  yield* eventually(
    Effect.sync(() => {
      expect(running.size).toBe(1);
    })
  );

  return fiber;
});

it.effect("stops each query it started, however often the app watches", () =>
  Effect.gen(function* () {
    const told = yield* Ref.make(0);

    for (const _ of [1, 2]) {
      const fiber = yield* watching(told);
      yield* Fiber.interrupt(fiber);
      expect(running.size).toBe(0);
    }
  }).pipe(Effect.provide([HealthStore.layer, iphone]))
);

it.effect(
  "tells of a movement, and not of being set up, each time it watches",
  () =>
    Effect.gen(function* () {
      const told = yield* Ref.make(0);

      for (const total of [2, 4]) {
        const fiber = yield* watching(told);
        yield* moves;
        yield* moves;
        yield* settled;
        const count = yield* Ref.get(told);
        expect(count).toBe(total);
        yield* Fiber.interrupt(fiber);
      }
    }).pipe(Effect.provide([HealthStore.layer, iphone]))
);
