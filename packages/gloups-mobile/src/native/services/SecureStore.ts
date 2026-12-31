import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { expo, type NativeError } from "./Module.ts";

/** The keychain on iOS, encrypted preferences on Android. */
export class SecureStore extends Context.Service<
  SecureStore,
  {
    readonly get: (key: string) => Effect.Effect<string | null, NativeError>;
    readonly set: (
      key: string,
      value: string
    ) => Effect.Effect<void, NativeError>;
    readonly remove: (key: string) => Effect.Effect<void, NativeError>;
  }
>()("@gloups/mobile/native/services/SecureStore") {}

interface ExpoSecureStore {
  readonly getValueWithKeyAsync: (
    key: string,
    options: object
  ) => Promise<string | null>;
  /** The value comes first. */
  readonly setValueWithKeyAsync: (
    value: string,
    key: string,
    options: object
  ) => Promise<void>;
  readonly deleteValueWithKeyAsync: (
    key: string,
    options: object
  ) => Promise<void>;
}

const store = expo<ExpoSecureStore>("ExpoSecureStore");

export const layer = Layer.succeed(
  SecureStore,
  SecureStore.of({
    get: (key) =>
      store("get", (native) => native.getValueWithKeyAsync(key, {})),
    set: (key, value) =>
      store("set", (native) => native.setValueWithKeyAsync(value, key, {})),
    remove: (key) =>
      store("remove", (native) => native.deleteValueWithKeyAsync(key, {})),
  })
);

/** Keeps its values in `entries`, for a test. */
export const layerTest = (
  entries = new Map<string, string>()
): Layer.Layer<SecureStore> =>
  Layer.succeed(
    SecureStore,
    SecureStore.of({
      get: (key) => Effect.sync(() => entries.get(key) ?? null),
      set: (key, value) => Effect.sync(() => void entries.set(key, value)),
      remove: (key) => Effect.sync(() => void entries.delete(key)),
    })
  );
