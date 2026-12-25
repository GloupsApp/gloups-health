// AsyncStorage's own native module, with the calls its JavaScript makes, so
// every `gloups.*` value already on a phone is read as it is.
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";

import { turbo } from "./Module.ts";

interface AsyncStorage {
  readonly legacy_multiGet: (
    keys: readonly string[]
  ) => Promise<readonly (readonly [string, string | null])[]>;
  readonly legacy_multiSet: (
    entries: readonly (readonly [string, string])[]
  ) => Promise<void>;
  readonly legacy_multiRemove: (keys: readonly string[]) => Promise<void>;
  readonly legacy_getAllKeys: () => Promise<readonly string[]>;
  readonly legacy_clear: () => Promise<void>;
}

const native = turbo<AsyncStorage>("RNAsyncStorage");

const storage = <A>(
  method: string,
  use: (module: AsyncStorage) => Promise<A>
): Effect.Effect<A, KeyValueStore.KeyValueStoreError> =>
  Effect.mapError(
    native(method, use),
    (cause) =>
      new KeyValueStore.KeyValueStoreError({
        method,
        message: "The phone's storage refused",
        cause,
      })
  );

const keys = storage("keys", (module) => module.legacy_getAllKeys());

export const layer: Layer.Layer<KeyValueStore.KeyValueStore> = Layer.succeed(
  KeyValueStore.KeyValueStore,
  KeyValueStore.makeStringOnly({
    get: (key) =>
      Effect.map(
        storage("get", (module) => module.legacy_multiGet([key])),
        (entries) => entries[0]?.[1] ?? undefined
      ),
    set: (key, value) =>
      storage("set", (module) => module.legacy_multiSet([[key, value]])),
    remove: (key) =>
      storage("remove", (module) => module.legacy_multiRemove([key])),
    clear: storage("clear", (module) => module.legacy_clear()),
    size: Effect.map(keys, (all) => all.length),
    keys,
  })
);

/** Keeps its values in memory, for a test. */
export const { layerMemory } = KeyValueStore;
