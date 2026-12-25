import { expect, layer } from "@effect/vitest";
import { type Entry, OutboxState } from "@gloups/client/Outbox";
import { SyncHealth } from "@gloups/domain/Body/SyncHealth.command";
import { WeighIn } from "@gloups/domain/Body/WeighIn.command";
import { UseFavorite } from "@gloups/domain/Kitchen/UseFavorite.command";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";

import {
  AtHome,
  type Home,
  phone,
  sam as person,
  samsHome,
  soon,
} from "../app-on-phone.ts";
import { answers, logged, now } from "../sync/journal.ts";
import { said, saidWith, using } from "./person.ts";

const OUTBOX = "gloups.p.sam.outbox";

/** Something the server asked to wait for. */
const entry = (
  commandId: string,
  draft: Entry["draft"],
  uploaded = false
): Entry => ({
  at: 0,
  commandId,
  committed: null,
  draft,
  sent: false,
  tries: 1,
  uploaded,
  waitsUntil: now,
});

const holds = Effect.fnUntraced(function* (
  entries: readonly Entry[],
  unread: readonly unknown[] = []
) {
  const store = yield* KeyValueStore.KeyValueStore;
  const outbox = yield* Schema.encodeEffect(Schema.fromJsonString(OutboxState))(
    {
      dropped: [],
      entries,
      unread: [],
      unwanted: [],
    }
  );
  const rows = yield* Schema.encodeEffect(
    Schema.fromJsonString(Schema.Unknown)
  )(unread);
  yield* store.set(
    OUTBOX,
    Str.replace(outbox, '"unread":[]', `"unread":${rows}`)
  );
});

const meal = entry("c1", { write: logged({ mealId: "m2" }) });
const weight = entry("c2", {
  write: WeighIn.make({ at: now, kg: 74, person }),
});
/** What the app does by itself beside them: nobody would miss it. */
const byItself = [
  entry("c3", {
    write: SyncHealth.make({ activity: [], person, weights: [] }),
  }),
  entry("c4", {
    uses: 0,
    write: UseFavorite.make({ favoriteId: "f1", person }),
  }),
];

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

/** The server refuses the session, and the phone hears of it. */
const leaves = Effect.fnUntraced(function* (
  sam: Effect.Success<typeof settings>
) {
  sam.home.signIn.answer = () =>
    Response.json({ _tag: "SignedOut" }, { status: 401 });
  yield* sam.open("settings/agents");
  yield* sam.sees("account.welcome.title");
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
        yield* sam.keys.pipe(
          Effect.map((keys) => new Set(keys)),
          answers(new Set(["gloups.catalog.country", "gloups.policy"]))
        );
        expect(sam.home.told).toStrictEqual(["in sam", "out", "forget Google"]);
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
        yield* sam.keys.pipe(answers(["gloups.policy"]));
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
        yield* holds([meal, ...byItself]);
        const sam = yield* settings;
        yield* sam.pressSignOut;

        expect(sam.alerts()).toMatchObject([
          { message: said("home.settings.signOutAlert.unsentOne") },
        ]);
      })
    );

    it.effect("hears of a weight as of a meal", () =>
      Effect.gen(function* () {
        yield* holds([weight]);
        const sam = yield* settings;
        yield* sam.pressSignOut;

        expect(sam.alerts()).toMatchObject([
          { message: said("home.settings.signOutAlert.changeOne") },
        ]);
      })
    );

    it.effect("counts what the app cannot read, but not what it did", () =>
      Effect.gen(function* () {
        yield* holds([meal, weight, ...byItself], [{ from: "later" }]);
        const sam = yield* settings;
        yield* sam.pressSignOut;

        expect(sam.alerts()).toMatchObject([
          {
            message: saidWith("home.settings.signOutAlert.changeMany")({
              count: 3,
            }),
          },
        ]);
      })
    );

    it.effect("counts the meals an earlier build kept", () =>
      Effect.gen(function* () {
        const store = yield* KeyValueStore.KeyValueStore;
        yield* store.set(
          "gloups.pendingQueue",
          '[{"id":"q1","kind":"text","payload":"soup","attempts":0,"createdAt":"1970-01-01T00:00:00.000Z"}]'
        );
        // They are not handed over before the server can be asked for the day.
        const home = yield* AtHome;
        home.unasked.add("DaySheet");
        const sam = yield* settings;
        yield* sam.pressSignOut;

        expect(sam.alerts()).toMatchObject([
          { message: said("home.settings.signOutAlert.unsentOne") },
        ]);
      })
    );

    it.effect("takes back the photo of a meal that was never sent", () =>
      Effect.gen(function* () {
        const key = "sam/p1.jpg";
        yield* holds([
          entry(
            "c1",
            {
              photo: "p1.jpg",
              write: logged({ mealId: "m2", photos: [key] }),
            },
            true
          ),
        ]);
        const sam = yield* settings;
        yield* sam.pressSignOut;
        yield* sam.answers("home.settings.signOut.label");
        yield* sam.sees("account.welcome.title");

        expect(sam.home.takenBack).toStrictEqual([key]);
      })
    );

    it.effect("keeps Health of an account that outlived its erasing", () =>
      Effect.gen(function* () {
        const sam = yield* settings;
        sam.home.erasing.ends = "unasked";
        yield* sam.press("home.settings.forgetAll");
        yield* sam.answers("home.settings.forget.confirm");
        yield* sam.answers("common.ok");

        yield* TestClock.adjust("3 minutes");
        sam.home.refused.add("sam");
        yield* leaves(sam);
        expect(sam.home.healthMeals.size).toBe(1);
      })
    );

    it.effect("empties Health when only the answer was lost", () =>
      Effect.gen(function* () {
        const sam = yield* settings;
        sam.home.erasing.ends = "unheard";
        yield* sam.press("home.settings.forgetAll");
        yield* sam.answers("home.settings.forget.confirm");
        yield* sam.answers("common.ok");

        sam.home.refused.add("sam");
        yield* leaves(sam);
        expect(sam.home.healthMeals.size).toBe(0);
      })
    );
  }
);

layer(phone({ agreed: { version: 1 }, home: used, os: "ios" }), {
  buildPerTest: true,
})("sam, asked again for a consent", (it) => {
  const refuses = Effect.gen(function* () {
    const sam = yield* settings;
    yield* sam.press("account.consent.decline");
    yield* sam.answers("account.consent.refuse.erase");

    return sam;
  });

  it.effect("refuses it, and leaves nothing here or in Health", () =>
    Effect.gen(function* () {
      const sam = yield* refuses;
      yield* sam.sees("account.welcome.title");
      expect([...sam.home.keychain]).toStrictEqual([]);
      expect(sam.home.healthMeals.size).toBe(0);
    })
  );

  it.effect("stays when nothing could be erased", () =>
    Effect.gen(function* () {
      const store = yield* AtHome;
      store.erasing.ends = "unasked";
      const sam = yield* refuses;
      yield* soon(
        Effect.sync(() => sam.alerts().length).pipe(
          Effect.filterOrFail((count) => count === 2)
        )
      );
      expect(sam.alerts()[1]).toMatchObject({
        title: said("account.consent.eraseFailed.title"),
      });
      expect(sam.home.keychain.size).toBe(1);
    })
  );
});
