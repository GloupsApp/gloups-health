import { PhotoFiles } from "@gloups/client/photos";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as KeyValueStore from "effect/persistence/KeyValueStore";

import { Widget } from "#native/services/Widget";
import { Reminders } from "#reminders/Reminders";

/**
 * What a phone keeps whoever signs in: the downloaded catalogue, the language
 * chosen, and which privacy policy was read on it.
 */
const DEVICE_KEY = /^gloups\.(?:catalog\.|language$|policy$)/u;

/** Every key an account left, whichever build wrote it. */
const removeKeys = Effect.gen(function* () {
  const store = yield* KeyValueStore.KeyValueStore;
  const keys = yield* store.keys;

  yield* Effect.forEach(
    Arr.filter(keys, (key) => !DEVICE_KEY.test(key)),
    (key) => Effect.ignore(store.remove(key)),
    { concurrency: 1, discard: true }
  );
}).pipe(Effect.ignore);

/**
 * Takes off this phone all that the person who leaves had on it: their keys,
 * photos that wait, reminders and widget. Whoever signs in next starts clean.
 *
 * Run `Outbox.clear` first, then close the Layer of their session, which still
 * writes as it closes. This comes last.
 */
export const clearPhone = Effect.gen(function* () {
  const photos = yield* PhotoFiles;
  const reminders = yield* Reminders;
  const widget = yield* Widget;

  yield* photos.removeAll;
  yield* reminders.clear;
  yield* widget.clearDay;
  yield* removeKeys;
}).pipe(Effect.withSpan("clearPhone"));
