import { personStore } from "@gloups/client/storage";
import { dateOf, type DayId } from "@gloups/domain/Day/Day.id";
import type { DayState } from "@gloups/domain/Day/Day.state";
import type { PersonId } from "@gloups/domain/Person.id";
import { totalsOf } from "@gloups/domain/rules/meal";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import {
  HealthStore,
  type MealExport,
  type WeightReading,
} from "#native/services/HealthStore";

import { healthPreferences, isHealthConnected } from "./health-settings.ts";

/** What Health was told of a meal, by its name. */
const Written = Schema.Record(
  Schema.String,
  Schema.Struct({
    /** The day it was on. */
    on: Schema.String,
    /** Null when Health may hold it, or a part of it, and with what figures is not known. */
    figures: Schema.Finite.pipe(Schema.Array, Schema.NullOr),
  })
);
type Written = typeof Written.Type;

const Stored = Schema.fromJsonString(Written);
const KEY = "health.meals";

const exportOf = (meal: DayState["meals"][number]): MealExport => {
  const { carbG, fatG, proteinG, totalKcal } = totalsOf(meal);

  return {
    id: meal.id,
    eatenAt: meal.eatenAt,
    kcal: totalKcal,
    proteinG,
    carbG,
    fatG,
  };
};

const figuresOf = ({ carbG, eatenAt, fatG, kcal, proteinG }: MealExport) => [
  eatenAt,
  kcal,
  proteinG,
  carbG,
  fatG,
];

/**
 * Keeps in Health what the journal says was eaten. None of it fails: Health
 * must never stop anyone from logging a meal.
 */
export class HealthMeals extends Context.Service<
  HealthMeals,
  {
    /**
     * Writes the meals of a day that Health does not know as they are, and
     * takes out those that left it. Give it what the server says, not what
     * still waits on the phone.
     */
    readonly mirror: (day: DayId, state: DayState) => Effect.Effect<void>;
    /**
     * Has `mirror` take out this meal once its day no longer has it, though
     * nothing here remembers it: an earlier build may have written it, or this
     * one before the person signed out.
     */
    readonly suspect: (day: DayId, id: string) => Effect.Effect<void>;
    /** Writes a weigh-in typed in Gloups, at the instant the journal keeps. */
    readonly writeWeight: (reading: WeightReading) => Effect.Effect<void>;
  }
>()("@gloups/mobile/sync/HealthMeals") {
  static readonly layer = (person: PersonId) =>
    Layer.effect(
      this,
      Effect.gen(function* () {
        const health = yield* HealthStore;
        const store = yield* KeyValueStore.KeyValueStore;
        const own = yield* Layer.build(personStore(person)).pipe(
          Effect.map(Context.get(KeyValueStore.KeyValueStore))
        );

        // Kept across launches, or each would write every day it shows again.
        let written: Written = yield* own.get(KEY).pipe(
          Effect.flatMap((stored) =>
            Schema.decodeEffect(Stored)(stored ?? "{}")
          ),
          Effect.orElseSucceed(() => ({}))
        );

        const wants = (kind: "writeMeals" | "writeWeights") =>
          Effect.gen(function* () {
            return (
              (yield* isHealthConnected) &&
              (yield* healthPreferences)[kind] &&
              (yield* health.isAvailable)
            );
          }).pipe(Effect.provideService(KeyValueStore.KeyValueStore, store));

        const write = Effect.fnUntraced(function* (
          on: string,
          meal: MealExport
        ) {
          const isWhole = yield* Effect.isSuccess(health.writeMeal(meal));
          written = Rec.set(written, meal.id, {
            on,
            figures: isWhole ? figuresOf(meal) : null,
          });
        });

        const forget = (id: string) =>
          health.forgetMeal(id).pipe(
            Effect.andThen(
              Effect.sync(() => {
                written = Rec.remove(written, id);
              })
            ),
            // Asked again the next time the day shows.
            Effect.ignore
          );

        const remember = Effect.suspend(() =>
          Schema.encodeEffect(Stored)(written)
        ).pipe(
          Effect.flatMap((json) => own.set(KEY, json)),
          // At worst the next launch writes them again.
          Effect.ignore
        );

        // One day at a time: a write takes a meal out, then puts it back.
        const turn = yield* Semaphore.make(1);

        const mirror = Effect.fn("HealthMeals.mirror")(
          function* (day: DayId, { meals }: DayState) {
            if (!(yield* wants("writeMeals"))) {
              return;
            }

            const before = written;
            const on = dateOf(day);
            const changed = Arr.filter(
              Arr.map(meals, exportOf),
              (meal) =>
                !Equal.equals(before[meal.id], { on, figures: figuresOf(meal) })
            );
            // One that moved to another day was written there under that day.
            const gone = Arr.filter(
              Rec.keys(before),
              (id) =>
                before[id]?.on === on &&
                !Arr.some(meals, (one) => one.id === id)
            );

            yield* Effect.forEach(gone, forget, {
              concurrency: 1,
              discard: true,
            });
            yield* Effect.forEach(changed, (meal) => write(on, meal), {
              concurrency: 1,
              discard: true,
            });

            if (written !== before) {
              yield* remember;
            }
          },
          // Native ends a write whoever waits for it: so does what remembers it.
          (work) => turn.withPermit(Effect.uninterruptible(work))
        );

        const suspect = Effect.fn("HealthMeals.suspect")(
          function* (day: DayId, id: string) {
            if (!Rec.has(written, id) && (yield* wants("writeMeals"))) {
              written = Rec.set(written, id, {
                on: dateOf(day),
                figures: null,
              });
              yield* remember;
            }
          },
          (work) => turn.withPermit(Effect.uninterruptible(work))
        );

        return HealthMeals.of({
          mirror,
          suspect,
          writeWeight: Effect.fn("HealthMeals.writeWeight")(function* (
            reading: WeightReading
          ) {
            if (yield* wants("writeWeights")) {
              yield* Effect.ignore(health.writeWeight(reading));
            }
          }),
        });
      })
    );
}
