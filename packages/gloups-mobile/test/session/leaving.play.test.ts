import { expect, layer } from "@effect/vitest";
import { OutboxState } from "@gloups/client/Outbox";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";

import { type Home, phone, samsHome } from "../app-on-phone.ts";
import { answers, logged, now } from "../sync/journal.ts";
import { said, using } from "./person.ts";

/** A meal the server asked to wait for. */
const waiting = Schema.encodeEffect(Schema.fromJsonString(OutboxState))({
  dropped: [],
  entries: [
    {
      at: 0,
      commandId: "c1",
      committed: null,
      draft: { write: logged({ mealId: "m2" }) },
      sent: false,
      tries: 1,
      uploaded: false,
      waitsUntil: now,
    },
  ],
  unread: [],
  unwanted: [],
});

/** Sam's phone, which holds a meal in Health and a catalogue. */
const used = (): Home => {
  const home = samsHome();
  home.files.set("file:///documents/SQLite/catalog-fr.db", new Uint8Array([1]));
  home.healthMeals.set("m1", {
    carbG: 1,
    eatenAt: 0,
    fatG: 1,
    id: "m1",
    kcal: 100,
    proteinG: 1,
  });

  return {
    ...home,
    stored: {
      ...home.stored,
      "gloups.catalog.country": "fr",
    },
  };
};

const settings = Effect.gen(function* () {
  const sam = yield* using;
  const store = yield* KeyValueStore.KeyValueStore;

  return {
    ...sam,
    alerts: () => Arr.filter(sam.device.log(), Predicate.isTagged("Alert")),
    keys: store.keys,
    pressSignOut: sam.presses(
      `${said("home.settings.signOut.label")}, sam@example.test`
    ),
  };
});

layer(phone({ home: used, os: "ios" }), { buildPerTest: true })(
  "sam, in the settings",
  (it) => {
    it.effect("signs out, and leaves nothing but what is the phone's", () =>
      Effect.gen(function* () {
        const sam = yield* settings;
        yield* sam.pressSignOut;
        yield* sam.answers("common.cancel");
        yield* sam.sees("home.settings.title");

        yield* sam.pressSignOut;
        yield* sam.answers("home.settings.signOut.label");
        yield* sam.sees("account.welcome.title");

        expect(sam.alerts()).toMatchObject(
          Arr.replicate({ message: said("home.settings.signOutAlert.keep") }, 2)
        );
        expect(sam.home.signIn.asked).toMatchObject([
          { authorization: "Bearer sam.signature" },
        ]);
        expect([...sam.home.keychain]).toStrictEqual([]);
        expect(sam.home.healthMeals.size).toBe(1);
        yield* sam.keys.pipe(answers(["gloups.catalog.country"]));
      })
    );

    it.effect("erases everything, here and in Health", () =>
      Effect.gen(function* () {
        const sam = yield* settings;
        yield* sam.press("home.settings.forgetAll");
        yield* sam.answers("home.settings.forget.confirm");
        yield* sam.sees("account.welcome.title");

        expect([...sam.home.keychain]).toStrictEqual([]);
        expect(sam.home.healthMeals.size).toBe(0);
        expect(sam.home.files.size).toBe(0);
        yield* sam.keys.pipe(answers([]));
      })
    );

    it.effect("keeps everything when the server cannot be reached", () =>
      Effect.gen(function* () {
        const sam = yield* settings;
        sam.home.erasing.ends = "unasked";
        yield* sam.press("home.settings.forgetAll");
        yield* sam.answers("home.settings.forget.confirm");
        yield* sam.press("home.settings.forgetAll");

        expect(sam.alerts()[1]).toMatchObject({
          message: said("account.forget.network"),
        });
        expect(sam.home.keychain.size).toBe(1);
        expect(sam.home.healthMeals.size).toBe(1);
        expect(sam.home.files.size).toBe(1);
      })
    );

    it.effect("hears what signing out would lose", () =>
      Effect.gen(function* () {
        const store = yield* KeyValueStore.KeyValueStore;
        const outbox = yield* waiting;
        yield* store.set("gloups.p.sam.outbox", outbox);
        const sam = yield* settings;
        yield* sam.pressSignOut;

        expect(sam.alerts()).toMatchObject([
          { message: said("home.settings.signOutAlert.unsentOne") },
        ]);
      })
    );
  }
);
