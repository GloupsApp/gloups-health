import { expect, layer } from "@effect/vitest";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { type DayState, emptyDay } from "@gloups/domain/Day/Day.state";
import { newMeal } from "@gloups/domain/Day/Meal";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Rec from "effect/Record";
import * as TestClock from "effect/testing/TestClock";

import * as HealthStore from "../../src/native/services/HealthStore.ts";
import { NativeError } from "../../src/native/services/Module.ts";
import * as Storage from "../../src/native/services/Storage.ts";
import { HealthMeals } from "../../src/sync/HealthMeals.ts";
import { alex, monday, now, rice, sam } from "./journal.ts";

const tuesday = dayOf(sam, "2026-12-22");

/** A day with these meals, each of so many calories. */
const day = (meals: Readonly<Record<string, number>>): DayState => ({
  ...emptyDay,
  meals: Arr.map(Rec.toEntries(meals), ([id, kcal]) =>
    newMeal({
      id,
      eatenAt: now,
      mealType: "lunch",
      source: "manual",
      title: "Rice",
      model: null,
      spread: 0,
      scale: null,
      photos: [],
      foods: [{ ...rice, portion: { ...rice.portion, kcal } }],
    })
  ),
});

/** Health as a phone has it, slow as it is, with what was asked of it in order. */
const slowHealth = () => {
  const log: string[] = [];
  const held = new Map<string, HealthStore.MealExport>();
  const refusals = { left: 0 };
  const step = (start: string, use: () => void, end: string) =>
    Effect.gen(function* () {
      log.push(start);
      yield* TestClock.withLive(Effect.sleep("2 millis"));

      if (refusals.left > 0) {
        refusals.left -= 1;

        return yield* NativeError.make({
          module: "CoreModule",
          method: "write",
          cause: "locked",
        });
      }

      use();
      log.push(end);
    });
  const store = Layer.effect(
    HealthStore.HealthStore,
    HealthStore.HealthStore.useSync((health) =>
      HealthStore.HealthStore.of({
        ...health,
        writeMeal: (meal) =>
          step(
            `writing ${meal.id} ${meal.kcal}`,
            () => held.set(meal.id, meal),
            `wrote ${meal.id} ${meal.kcal}`
          ),
        forgetMeal: (id) =>
          step(`forgetting ${id}`, () => held.delete(id), `forgot ${id}`),
      })
    )
  ).pipe(Layer.provide(HealthStore.layerTest()));
  /** What was done since the last time it was asked. */
  const done = () => log.splice(0);

  return { done, held, refusals, store };
};

const connect = KeyValueStore.KeyValueStore.use((store) =>
  store.set("gloups.health.connected", "true")
);

layer(Storage.layerMemory, { buildPerTest: true })(
  "the meals in Health",
  (it) => {
    it.effect("are written as they are eaten, with their figures", () =>
      Effect.gen(function* () {
        yield* connect;
        const { held, store } = slowHealth();
        yield* HealthMeals.use(({ mirror }) =>
          mirror(monday, day({ a: 400 }))
        ).pipe(
          Effect.provide(HealthMeals.layer(sam).pipe(Layer.provide(store)))
        );

        expect(held.get("a")).toStrictEqual({
          id: "a",
          eatenAt: now,
          kcal: 400,
          proteinG: 3,
          carbG: 28,
          fatG: 0,
        });
      })
    );

    it.effect("are written again only when they changed, launches apart", () =>
      Effect.gen(function* () {
        yield* connect;
        const { done, store } = slowHealth();
        const launch = (state: DayState) =>
          HealthMeals.use(({ mirror }) => mirror(monday, state)).pipe(
            Effect.provide(HealthMeals.layer(sam).pipe(Layer.provide(store)))
          );
        yield* launch(day({ a: 400, b: 100 }));
        done();
        yield* launch(day({ a: 400, b: 100 }));
        const same = done();
        yield* launch(day({ a: 400, b: 120 }));

        expect([same, done()]).toStrictEqual([
          [],
          ["writing b 120", "wrote b 120"],
        ]);
      })
    );

    it.effect("are never written by two at once, and the last word wins", () =>
      Effect.gen(function* () {
        yield* connect;
        const { done, held, store } = slowHealth();
        yield* Effect.gen(function* () {
          const { mirror } = yield* HealthMeals;
          yield* Effect.forEach(
            [400, 500, 600],
            (kcal) => mirror(monday, day({ a: kcal })),
            { concurrency: "unbounded" }
          );
        }).pipe(
          Effect.provide(HealthMeals.layer(sam).pipe(Layer.provide(store)))
        );

        expect(done()).toStrictEqual([
          "writing a 400",
          "wrote a 400",
          "writing a 500",
          "wrote a 500",
          "writing a 600",
          "wrote a 600",
        ]);
        expect(held.get("a")?.kcal).toBe(600);
      })
    );

    it.effect(
      "are taken out once they left the day, at a later launch too",
      () =>
        Effect.gen(function* () {
          yield* connect;
          const { held, store } = slowHealth();
          const launch = (state: DayState) =>
            HealthMeals.use(({ mirror }) => mirror(monday, state)).pipe(
              Effect.provide(HealthMeals.layer(sam).pipe(Layer.provide(store)))
            );
          yield* launch(day({ a: 400, b: 100 }));
          yield* launch(day({ b: 100 }));

          expect([...held.keys()]).toStrictEqual(["b"]);
        })
    );

    it.effect(
      "stay when they moved to another day, whichever is told first",
      () =>
        Effect.gen(function* () {
          yield* connect;
          const { held, store } = slowHealth();
          yield* Effect.gen(function* () {
            const { mirror } = yield* HealthMeals;
            yield* mirror(monday, day({ a: 400, b: 100 }));
            yield* mirror(tuesday, day({ a: 400 }));
            yield* mirror(monday, day({}));
            yield* mirror(tuesday, day({ a: 400, b: 100 }));
          }).pipe(
            Effect.provide(HealthMeals.layer(sam).pipe(Layer.provide(store)))
          );

          expect([...held.keys()].toString()).toBe("a,b");
        })
    );

    it.effect("are written again after Health refused, and never fail", () =>
      Effect.gen(function* () {
        yield* connect;
        const { done, held, refusals, store } = slowHealth();
        yield* Effect.gen(function* () {
          const { mirror } = yield* HealthMeals;
          refusals.left = 1;
          yield* mirror(monday, day({ a: 400 }));
          expect(held.size).toBe(0);
          yield* mirror(monday, day({ a: 400 }));
          expect(held.get("a")?.kcal).toBe(400);

          refusals.left = 1;
          yield* mirror(monday, day({}));
          expect(held.size).toBe(1);
          yield* mirror(monday, day({}));
          expect(held.size).toBe(0);
          done();
          yield* mirror(monday, day({}));
          expect(done()).toStrictEqual([]);
        }).pipe(
          Effect.provide(HealthMeals.layer(sam).pipe(Layer.provide(store)))
        );
      })
    );

    it.effect(
      "go though another build wrote them, once their day says so",
      () =>
        Effect.gen(function* () {
          yield* connect;
          const { done, held, refusals, store } = slowHealth();
          held.set("old", {
            id: "old",
            eatenAt: now,
            kcal: 400,
            proteinG: 3,
            carbG: 28,
            fatG: 0,
          });
          yield* Effect.gen(function* () {
            const { mirror, suspect } = yield* HealthMeals;
            yield* suspect(monday, "old");
            yield* suspect(monday, "old");
            expect(done()).toStrictEqual([]);
            refusals.left = 1;
            yield* mirror(monday, day({}));
            expect(held.size).toBe(1);
          }).pipe(
            Effect.provide(HealthMeals.layer(sam).pipe(Layer.provide(store)))
          );

          yield* HealthMeals.use(({ mirror }) => mirror(monday, day({}))).pipe(
            Effect.provide(HealthMeals.layer(sam).pipe(Layer.provide(store)))
          );
          expect(held.size).toBe(0);
        })
    );

    it.effect("are not written where Health is not wanted", () =>
      Effect.gen(function* () {
        const { done, store } = slowHealth();
        const mirror = HealthMeals.use((meals) =>
          meals
            .mirror(monday, day({ a: 400 }))
            .pipe(Effect.andThen(meals.writeWeight({ at: now, kg: 71 })))
        ).pipe(
          Effect.provide(HealthMeals.layer(sam).pipe(Layer.provide(store)))
        );
        yield* mirror;
        yield* connect;
        yield* KeyValueStore.KeyValueStore.use((kept) =>
          kept.set("gloups.healthPreferences", '{"writeMeals":false}')
        );
        yield* mirror;

        expect(done()).toStrictEqual([]);
      })
    );

    it.effect("remember nothing of someone else's", () =>
      Effect.gen(function* () {
        yield* connect;
        const { done, store } = slowHealth();
        yield* HealthMeals.use(({ mirror }) =>
          mirror(monday, day({ a: 400 }))
        ).pipe(
          Effect.provide(HealthMeals.layer(sam).pipe(Layer.provide(store)))
        );
        done();
        yield* HealthMeals.use(({ mirror }) =>
          mirror(dayOf(alex, "2026-12-21"), day({}))
        ).pipe(
          Effect.provide(HealthMeals.layer(alex).pipe(Layer.provide(store)))
        );

        expect(done()).toStrictEqual([]);
      })
    );

    it.effect("come with the weigh-ins typed here, at their instant", () =>
      Effect.gen(function* () {
        yield* connect;
        const weights: HealthStore.WeightReading[] = [];
        yield* HealthMeals.use(({ writeWeight }) =>
          writeWeight({ at: now, kg: 71.4 })
        ).pipe(
          Effect.provide(
            HealthMeals.layer(sam).pipe(
              Layer.provide(HealthStore.layerTest({ weights }))
            )
          )
        );

        expect(weights).toStrictEqual([{ at: now, kg: 71.4 }]);
      })
    );
  }
);
