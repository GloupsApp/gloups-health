import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Schema from "effect/Schema";

import { CHOICE_KEY, keepLanguageChoice, languageChoice } from "#i18n/choice";
import { LanguageChoice, speechOf } from "#i18n/language";
import { Locales } from "#native/services/Locales";
import { Sqlite } from "#native/services/Sqlite";
import { Widget } from "#native/services/Widget";

/** The language the app speaks now, for what has no screen to ask. */
export const spokenLanguage = Effect.gen(function* () {
  const locales = yield* Locales;
  const choice = yield* languageChoice;
  const phone = yield* locales.current;

  return speechOf({ choice, phone }).language;
});

/** Says it to the widget, which would speak the phone's. */
export const tellWidget = Effect.gen(function* () {
  const { setLanguage } = yield* Widget;
  const language = yield* spokenLanguage;
  yield* setLanguage(language);
});

/**
 * The choice an earlier build kept, in a database of its own. "system" when it
 * has none, so that a phone is only asked once.
 */
const earlierChoice = Effect.gen(function* () {
  const { open } = yield* Sqlite;
  const database = yield* open("ExpoSQLiteStorage");
  const tables = yield* database.all(
    "select name from sqlite_master where type = 'table' and name = 'storage'"
  );

  if (Arr.isReadonlyArrayEmpty(tables)) {
    return "system";
  }

  const [row] = yield* database.all(
    "select value from storage where key = ?",
    CHOICE_KEY
  );

  return Schema.is(LanguageChoice)(row?.["value"]) ? row["value"] : "system";
}).pipe(Effect.scoped);

/**
 * Carries the language over from an earlier build. The app's first screen reads
 * it, so this has to end before. Delete it two builds after the first with it.
 */
export const carryOver = Effect.gen(function* () {
  const store = yield* KeyValueStore.KeyValueStore;

  if ((yield* store.get(CHOICE_KEY)) === undefined) {
    const choice = yield* earlierChoice;
    yield* keepLanguageChoice(choice);
  }
  // A phone that cannot say is asked again at the next launch.
}).pipe(Effect.ignore);

export const layer = carryOver.pipe(
  Effect.andThen(tellWidget),
  Layer.effectDiscard
);
