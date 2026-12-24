// What this phone remembers of Health, under the keys of every build before.
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Schema from "effect/Schema";

import { HealthStore } from "#native/services/HealthStore";

const CONNECTED_KEY = "gloups.health.connected";
const LAST_READ_KEY = "gloups.health.lastSync";
const BACKFILLED_KEY = "gloups.health.weightsBackfilled";
const PREFERENCES_KEY = "gloups.healthPreferences";

/** On until it is said otherwise, so a preference added later has a value. */
const preference = Schema.Boolean.pipe(
  Schema.withDecodingDefaultKey(Effect.succeed(true))
);

/** What goes from Health to Gloups, and back. */
export const HealthPreferences = Schema.Struct({
  activity: preference,
  steps: preference,
  weight: preference,
  writeMeals: preference,
  writeWeights: preference,
});
export type HealthPreferences = typeof HealthPreferences.Type;

const everything: HealthPreferences = {
  activity: true,
  steps: true,
  weight: true,
  writeMeals: true,
  writeWeights: true,
};

const Stored = Schema.fromJsonString(HealthPreferences);

const read = (key: string) =>
  Effect.flatMap(KeyValueStore.KeyValueStore, (store) => store.get(key));

const write = (key: string, value: string) =>
  Effect.flatMap(KeyValueStore.KeyValueStore, (store) => store.set(key, value));

export const healthPreferences = read(PREFERENCES_KEY).pipe(
  Effect.flatMap((stored) => Schema.decodeEffect(Stored)(stored ?? "{}")),
  Effect.orElseSucceed(() => everything)
);

export const keepHealthPreferences = (chosen: HealthPreferences) =>
  Schema.encodeEffect(Stored)(chosen).pipe(
    Effect.orDie,
    Effect.flatMap((json) => write(PREFERENCES_KEY, json))
  );

/** When Health was last read, null if it never was. */
export const lastHealthRead = read(LAST_READ_KEY).pipe(
  Effect.flatMap(Schema.decodeUnknownEffect(Schema.DateTimeUtcFromString)),
  Effect.map(DateTime.toEpochMillis),
  Effect.orElseSucceed(() => null)
);

export const keepLastHealthRead = (at: number) =>
  write(LAST_READ_KEY, DateTime.formatIso(DateTime.makeUnsafe(at)));

/** Whether the scale's past was read, which is done once. */
export const weightsBackfilled = Effect.map(
  read(BACKFILLED_KEY),
  (stored) => stored !== undefined
);

export const keepWeightsBackfilled = write(BACKFILLED_KEY, "true");

/**
 * Whether the person ever said yes to Health's sheet. A read by an earlier
 * version counts as one, since that version remembered nothing else.
 */
export const isHealthConnected = Effect.zipWith(
  read(CONNECTED_KEY),
  read(LAST_READ_KEY),
  (connected, last) => connected !== undefined || last !== undefined
).pipe(Effect.orElseSucceed(() => false));

/**
 * Shows Health's sheet, from a press that asked for it, and remembers a yes:
 * nothing else may raise that sheet.
 */
export const connectHealth = Effect.gen(function* () {
  const health = yield* HealthStore;

  if (!(yield* health.isAvailable) || !(yield* health.requestPermissions)) {
    return false;
  }

  yield* write(CONNECTED_KEY, "true");

  return true;
}).pipe(Effect.orElseSucceed(() => false));
