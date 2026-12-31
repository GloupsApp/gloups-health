import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";

import {
  CHOICE_KEY,
  keepLanguageChoice,
  languageChoice,
} from "../../src/i18n/choice.ts";

const refusal = Effect.fail(
  new KeyValueStore.KeyValueStoreError({
    message: "disk full",
    method: "any",
  })
);

const broken = Layer.succeed(
  KeyValueStore.KeyValueStore,
  KeyValueStore.makeStringOnly({
    clear: refusal,
    get: () => refusal,
    remove: () => refusal,
    set: () => refusal,
    keys: refusal,
    size: refusal,
  })
);

it.effect("follows the phone until someone picks a language", () =>
  Effect.gen(function* () {
    const before = yield* languageChoice;
    yield* keepLanguageChoice("fr");
    const after = yield* languageChoice;

    expect([before, after]).toStrictEqual(["system", "fr"]);
  }).pipe(Effect.provide(KeyValueStore.layerMemory))
);

it.effect("reads the bare word today's app stored", () =>
  Effect.gen(function* () {
    const store = yield* KeyValueStore.KeyValueStore;
    yield* keepLanguageChoice("en");
    const kept = yield* store.get(CHOICE_KEY);

    expect(kept).toBe("en");
  }).pipe(Effect.provide(KeyValueStore.layerMemory))
);

it.effect("follows the phone when what is stored is not a choice", () =>
  Effect.gen(function* () {
    const store = yield* KeyValueStore.KeyValueStore;
    yield* store.set(CHOICE_KEY, "de");
    const kept = yield* languageChoice;

    expect(kept).toBe("system");
  }).pipe(Effect.provide(KeyValueStore.layerMemory))
);

it.effect("goes on when the store refuses", () =>
  Effect.gen(function* () {
    yield* keepLanguageChoice("fr");
    const kept = yield* languageChoice;

    expect(kept).toBe("system");
  }).pipe(Effect.provide(broken))
);
