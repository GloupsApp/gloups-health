import { NodeServices } from "@effect/platform-node";
import { layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";

import { CHOICE_KEY, keepLanguageChoice } from "../../src/i18n/choice.ts";
import * as Locales from "../../src/native/services/Locales.ts";
import { Sqlite } from "../../src/native/services/Sqlite.ts";
import * as Storage from "../../src/native/services/Storage.ts";
import * as TestSqlite from "../../src/native/services/testing/Sqlite.ts";
import * as Widget from "../../src/native/services/Widget.ts";
import * as Language from "../../src/sync/language.ts";
import { answers } from "./journal.ts";

/** A phone in French, and the databases of the build before. */
const phone = Layer.unwrap(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const directory = yield* fs.makeTempDirectoryScoped();

    return TestSqlite.layerTest(directory);
  })
).pipe(
  Layer.provide(NodeServices.layer),
  Layer.merge(
    Layer.merge(
      Storage.layerMemory,
      Locales.layerTest([
        { languageCode: "fr", languageTag: "fr-FR", regionCode: "FR" },
      ])
    )
  )
);

/** What an earlier build kept in its own store. */
const earlier = (value: string) =>
  Effect.gen(function* () {
    const { open } = yield* Sqlite;
    const database = yield* open("ExpoSQLiteStorage");
    yield* database.run(
      "create table storage (key text primary key not null, value text)"
    );
    yield* database.run("insert into storage values (?, ?)", CHOICE_KEY, value);
  }).pipe(Effect.scoped);

const choice = KeyValueStore.KeyValueStore.use((store) =>
  store.get(CHOICE_KEY)
);

/** What the widget speaks once the app has started. */
const widgetAfterStart = Effect.gen(function* () {
  const shown: Widget.TestWidget = {};
  yield* Layer.build(
    Language.layer.pipe(Layer.provide(Widget.layerTest(shown)))
  );

  return shown.language;
}).pipe(Effect.scoped);

layer(phone, { buildPerTest: true })("the language", (it) => {
  it.effect(
    "chosen in an earlier build is carried over, to the widget too",
    () =>
      Effect.gen(function* () {
        yield* earlier("en");
        yield* widgetAfterStart.pipe(answers("en"));
        yield* choice.pipe(answers("en"));
      })
  );

  it.effect("chosen since then stands", () =>
    Effect.gen(function* () {
      yield* earlier("en");
      yield* keepLanguageChoice("fr");
      yield* widgetAfterStart.pipe(answers("fr"));
    })
  );

  it.effect(
    "is the phone's when nobody ever chose, and is not looked for again",
    () =>
      Effect.gen(function* () {
        yield* widgetAfterStart.pipe(answers("fr"));
        yield* choice.pipe(answers("system"));
      })
  );

  it.effect("is the phone's when what was kept is no language of ours", () =>
    Effect.gen(function* () {
      yield* earlier("de");
      yield* widgetAfterStart.pipe(answers("fr"));
    })
  );
});
