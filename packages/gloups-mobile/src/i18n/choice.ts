import * as Effect from "effect/Effect";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Schema from "effect/Schema";

import { LanguageChoice } from "./language.ts";

/** Kept through a sign-out: it says nothing about the person. */
export const CHOICE_KEY = "gloups.language";

/** The language chosen in the settings: the phone's until someone picks one. */
export const languageChoice: Effect.Effect<
  LanguageChoice,
  never,
  KeyValueStore.KeyValueStore
> = Effect.gen(function* () {
  const store = yield* KeyValueStore.KeyValueStore;
  const stored = yield* store.get(CHOICE_KEY);

  return Schema.is(LanguageChoice)(stored) ? stored : "system";
}).pipe(Effect.orElseSucceed(() => "system" as const));

/** A choice that cannot be kept still holds until the app closes. */
export const keepLanguageChoice = (
  choice: LanguageChoice
): Effect.Effect<void, never, KeyValueStore.KeyValueStore> =>
  Effect.gen(function* () {
    const store = yield* KeyValueStore.KeyValueStore;

    yield* store.set(CHOICE_KEY, choice);
  }).pipe(Effect.ignore);
