// What a phone keeps, from one person to the next.
import "../native-views/react-native.ts";
import { expect, layer } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";

import { OfflineCatalogue } from "../../src/catalogue/services/OfflineCatalogue.ts";
import { OpenJournal } from "../../src/session/services/OpenJournal.ts";
import { changeHands } from "../../src/session/services/phone-change.ts";
import { AtHome, type Home, phone, samsHome } from "../app-on-phone.ts";
import { answers } from "../sync/journal.ts";

const file = new Uint8Array([1]);

/** A phone someone has used for a while. */
const lived = (): Home => {
  const home = samsHome();
  home.healthMeals.set("m1", {
    carbG: 1,
    eatenAt: 0,
    fatG: 1,
    id: "m1",
    kcal: 100,
    proteinG: 1,
  });

  for (const path of [
    "documents/pending/plate.jpg",
    "documents/SQLite/catalog-fr.db",
    "cache/Camera/plate.jpg",
    "cache/DepthCamera/plate.jpg",
    "cache/plates/plate.jpg",
    "cache/export/gloups-2026-12-24.json",
    "cache/ImageManipulator/plate.jpg",
    "cache/app.gloups.health/fsCachedData/plate",
  ]) {
    home.files.set(`file:///${path}`, file);
  }

  return {
    ...home,
    stored: {
      "gloups.catalog.country": "fr",
      "gloups.catalog.version": "1",
      "gloups.health.connected": "true",
      "gloups.language": "en",
      "gloups.p.sam.outbox": "{}",
      "gloups.weekChoices": "{}",
    },
    widget: {
      day: {
        bonus: 0,
        budget: 2000,
        date: "2026-12-21",
        eaten: 100,
        moved: 0,
        remaining: 1900,
        usual: 0,
      },
    },
  };
};

const keysLeft = KeyValueStore.KeyValueStore.use((store) =>
  Effect.map(store.keys, (keys) => new Set(keys))
);

layer(phone({ home: lived, os: "ios" }), { buildPerTest: true })(
  "a phone someone leaves",
  (it) => {
    it.effect("starts without the photos an earlier build kept", () =>
      Effect.gen(function* () {
        const { files } = yield* AtHome;
        const left = Arr.filter([...files.keys()], (path) =>
          Str.endsWith(path, "/plate.jpg")
        );

        // One waits to be sent, one is looked at while it is read.
        expect(left).toStrictEqual([
          "file:///documents/pending/plate.jpg",
          "file:///cache/plates/plate.jpg",
        ]);
      })
    );

    it.effect(
      "keeps the language and the catalogue, and Health its meals",
      () =>
        Effect.gen(function* () {
          const { files, healthMeals, keychain, widget } = yield* AtHome;
          files.set("file:///cache/DepthCamera/since.jpg", file);
          yield* changeHands({ erased: false, next: null });

          yield* keysLeft.pipe(
            answers(
              new Set([
                "gloups.catalog.country",
                "gloups.catalog.version",
                "gloups.language",
              ])
            )
          );
          expect([...files.keys()]).toStrictEqual([
            "file:///documents/SQLite/catalog-fr.db",
          ]);
          expect([...keychain.keys()]).toStrictEqual([]);
          expect(healthMeals.size).toBe(1);
          expect(widget.day).toBeUndefined();
        })
    );

    it.effect("keeps nothing of an account that was erased", () =>
      Effect.gen(function* () {
        const { files, healthMeals } = yield* AtHome;
        const { state } = yield* OfflineCatalogue;
        const held = state.pipe(
          Stream.runHead,
          Effect.map(Option.map((now) => now.held?.country))
        );
        const before = yield* held;
        yield* changeHands({ erased: true, next: null });

        yield* keysLeft.pipe(answers(new Set(["gloups.language"])));
        expect([files.size, healthMeals.size]).toStrictEqual([0, 0]);
        // Whoever comes next is not told of a catalogue that is gone.
        expect([before, yield* held]).toStrictEqual([
          Option.some("fr"),
          Option.some(undefined),
        ]);
      })
    );

    it.effect("ends the erasure of an app that was closed half way", () =>
      Effect.gen(function* () {
        const { healthMeals } = yield* AtHome;
        const store = yield* KeyValueStore.KeyValueStore;
        yield* store.set("gloups.erased", "true");
        yield* changeHands({ erased: false, next: null });

        expect(healthMeals.size).toBe(0);
        yield* keysLeft.pipe(answers(new Set(["gloups.language"])));
      })
    );

    it.effect("waits for what the session keeps open to close", () =>
      Effect.gen(function* () {
        const store = yield* KeyValueStore.KeyValueStore;
        const { hold } = yield* OpenJournal;
        const closing = Effect.gen(function* () {
          yield* Effect.addFinalizer(() =>
            Effect.orDie(store.set("gloups.p.sam.saved", "last words"))
          );
          yield* Effect.sleep("1 second");
        }).pipe(
          Effect.scoped,
          (inner) => Effect.andThen(hold, inner),
          Effect.scoped
        );
        yield* Effect.forkChild(closing, { startImmediately: true });
        const changing = yield* Effect.forkChild(
          changeHands({ erased: false, next: null })
        );
        yield* TestClock.adjust("1 second");
        yield* Fiber.join(changing);

        yield* store.get("gloups.p.sam.saved").pipe(answers(undefined));
      })
    );
  }
);
