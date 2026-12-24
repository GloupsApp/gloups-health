// The settings, in the whole app over the whole journal.
import { expect, layer } from "@effect/vitest";
import { Account } from "@gloups/domain/Account/Account.aggregate";
import { RecordStoreEvent } from "@gloups/domain/Account/RecordStoreEvent.command";
import { Body } from "@gloups/domain/Body/Body.aggregate";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Predicate from "effect/Predicate";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import { Locator, TestHost } from "effect/ui/testing";

import {
  phone,
  sam as person,
  samsHome,
  sheets,
  soon,
} from "../app-on-phone.ts";
import { labelled, withProp } from "../kit/bench.ts";
import { said, saidWith, using } from "../session/person.ts";
import { answers, setClock } from "../sync/journal.ts";

const alertsOf = ({
  device,
}: Effect.Success<typeof using>): readonly object[] =>
  Arr.filter(device.log(), Predicate.isTagged("Alert"));

const kitchen = Account.use((accounts) =>
  Effect.map(accounts.get(Account.ref(person)), (account) => account.kitchen)
);

layer(phone({ os: "ios" }), { buildPerTest: true })("the settings", (it) => {
  it.effect("speaks another language at once, everywhere", () =>
    Effect.gen(function* () {
      const sam = yield* using;
      yield* sam.presses(
        `${said("home.settings.language.label")}, ${said("home.settings.language.system")}`
      );
      sam.device.answerAlert("English");
      yield* sam.finds(withProp("title")("Settings"));

      const store = yield* KeyValueStore.KeyValueStore;
      yield* store.get("gloups.language").pipe(answers("en"));
      expect(sam.home.widget.language).toBe("en");
    })
  );

  it.effect("turns the reminders on, and keeps the choice", () =>
    Effect.gen(function* () {
      const sam = yield* using;
      const reminders = labelled(said("home.settings.reminders.label"));
      const isOn = () => sam.play.root.get(reminders).props?.["value"];
      const before = isOn();
      yield* sam.play.fire(reminders, "change", { checked: true });
      yield* soon(
        KeyValueStore.KeyValueStore.use((store) =>
          store
            .get("gloups.reminders")
            .pipe(Effect.filterOrFail((kept) => kept === "on"))
        )
      );

      expect([before, isOn()]).toStrictEqual([false, true]);
    })
  );

  it.effect("leaves the store's word on what the subscription is", () =>
    Effect.gen(function* () {
      const sam = yield* using;
      yield* sam.presses(
        `${said("home.settings.subscription.yours")}, ${saidWith("home.quota.leftMany")({ n: 3 })}`
      );
      yield* sam.sees("account.paywall.reasons.settings.title");
      yield* sam.press("account.paywall.links.restore");
      // The server has all that time to hear of it from the store.
      yield* TestClock.adjust("12 seconds");
      yield* sam.finds(
        Locator.text(
          saidWith("account.paywall.noneFound")({ store: "App Store" })
        )
      );
    })
  );
});

layer(phone({ os: "ios" }), { buildPerTest: true })("the export", (it) => {
  it.effect("goes to the share sheet, and leaves no copy", () =>
    Effect.gen(function* () {
      const sam = yield* using;
      sam.home.signIn.answer = () =>
        Response.json({ user: { createdAt: "2026-06-01T08:00:00.000Z" } });
      yield* sam.press("home.settings.export.label");
      const shared = Effect.suspend(() =>
        Arr.findFirst(sam.device.log(), Predicate.isTagged("Share")).pipe(
          Effect.fromOption
        )
      );
      yield* soon(shared);
      const [[path, contents] = ["", new Uint8Array()]] = [...sam.home.files];
      expect(path).toMatch(
        /^file:\/\/\/cache\/export\/gloups-\d{4}-\d\d-\d\d\.json$/u
      );
      expect(new TextDecoder().decode(contents)).toContain(
        '"createdAt":"2026-06-01T08:00:00.000Z"'
      );

      sam.device.answerShare();
      yield* TestHost.settle;
      expect([...sam.home.files]).toStrictEqual([]);
      expect(alertsOf(sam)).toStrictEqual([]);
    })
  );

  it.effect("says when it could not be prepared", () =>
    Effect.gen(function* () {
      const sam = yield* using;
      sam.home.signIn.answer = null;
      yield* sam.press("home.settings.export.label");
      yield* sam.answers("common.ok");
      expect(alertsOf(sam)).toMatchObject([
        { title: said("home.settings.exportFailed.title") },
      ]);
    })
  );
});

layer(phone({ os: "ios", purchases: { price: "4,99 €" } }), {
  buildPerTest: true,
})("the paywall", (it) => {
  it.effect("sells, and closes once the server has heard of it", () =>
    Effect.gen(function* () {
      const sam = yield* using;
      yield* sam.open("paywall?reason=low");
      yield* sam.sees("account.paywall.reasons.low.title");
      yield* sam.finds(
        Locator.text(saidWith("account.paywall.perMonth")({ price: "4,99 €" }))
      );
      yield* sam.press("account.paywall.subscribe");

      const accounts = yield* Account;
      yield* accounts.send(
        RecordStoreEvent.make({
          paidUntil: null,
          person,
          product: "monthly",
          saidAt: 1,
          type: "INITIAL_PURCHASE",
        })
      );
      yield* soon(sam.play.expect(sheets).toHaveCount(0));
    })
  );
});

layer(phone({ os: "ios" }), { buildPerTest: true })("the kitchen", (it) => {
  it.effect("saves each choice as it is made", () =>
    Effect.gen(function* () {
      const sam = yield* using;
      yield* sam.open("settings/kitchen");
      yield* sam.press("account.kitchen.more");
      yield* sam.press("planning.kitchen.diets.vegan");
      yield* sam.press("planning.kitchen.allergies.gluten");
      yield* sam.press("planning.kitchen.allergies.eggs");
      yield* sam.press("planning.kitchen.allergies.gluten");
      yield* sam.play.fire(
        labelled(said("account.kitchen.dislikes")),
        "endEditing",
        { value: " coriandre " }
      );

      yield* soon(
        kitchen.pipe(
          Effect.filterOrFail(({ dislikes }) => dislikes === "coriandre")
        )
      );
      const { allergies, diet, household } = yield* kitchen;
      expect([allergies, diet, household]).toStrictEqual([
        ["eggs"],
        "vegan",
        2,
      ]);
    })
  );
});

const goal = (key: string) => said(`account.profile.goals.${key}`);

layer(phone({ os: "ios" }), { buildPerTest: true })("the profile", (it) => {
  it.effect("saves what was changed, and closes", () =>
    Effect.gen(function* () {
      // Nobody born in 1990 is an adult where a test's clock starts.
      yield* setClock;
      const sam = yield* using;
      yield* sam.open("settings/profile");
      yield* sam.presses(goal("maintain"));
      yield* sam.press("common.save");
      yield* soon(sam.play.expect(sheets).toHaveCount(0));

      const bodies = yield* Body;
      const { profile } = yield* bodies.get(Body.ref(person));
      expect(profile).toMatchObject({
        goal: "maintain",
        rateKgPerWeek: 0,
        targetWeightKg: null,
      });
      expect(alertsOf(sam)).toStrictEqual([]);
    })
  );

  it.effect("asks before it loses a change", () =>
    Effect.gen(function* () {
      const sam = yield* using;
      yield* sam.open("settings/profile");
      yield* sam.presses(goal("gain"));
      yield* sam.press("common.cancel");
      yield* sam.answers("common.continue");
      yield* sam.play.expect(sheets).toHaveCount(1);

      yield* sam.press("common.cancel");
      yield* sam.answers("account.profile.discard.confirm");
      yield* sam.play.expect(sheets).toHaveCount(0);
      expect(alertsOf(sam)).toHaveLength(2);

      const bodies = yield* Body;
      const { profile } = yield* bodies.get(Body.ref(person));
      expect(profile?.goal).toBe("lose");
    })
  );

  it.effect("leaves at once when nothing was changed", () =>
    Effect.gen(function* () {
      const sam = yield* using;
      yield* sam.open("settings/profile");
      yield* sam.press("common.cancel");
      yield* sam.play.expect(sheets).toHaveCount(0);
    })
  );
});

const agent = {
  clientId: "client/1",
  connectedAt: "2026-11-09T12:00:00.000Z",
  name: "Synthetic Assistant",
  scopes: ["meals:read"],
  uri: "https://assistant.example/about",
};

const withAgents = () => {
  const home = samsHome();
  home.signIn.answer = () => Response.json([agent]);

  return home;
};

layer(phone({ home: withAgents, os: "ios" }), { buildPerTest: true })(
  "the assistants",
  (it) => {
    it.effect("are named with where they live, and sent away", () =>
      Effect.gen(function* () {
        const sam = yield* using;
        yield* sam.open("settings/agents");
        yield* sam.finds(Locator.text("Synthetic Assistant"));
        yield* sam.finds(Locator.text(/^assistant\.example · /u));

        yield* sam.presses(
          saidWith("account.agents.disconnectName")({ name: agent.name })
        );
        let isGone = false;
        sam.home.signIn.answer = () => {
          if (isGone) {
            return Response.json([]);
          }

          isGone = true;

          return new Response(null, { status: 204 });
        };
        yield* sam.answers("account.agents.disconnect");
        yield* sam.sees("account.agents.emptyTitle");

        expect(sam.home.signIn.asked[1]).toMatchObject({
          authorization: "Bearer sam.signature",
          url: "https://api.example.test/api/me/agents/client%2F1",
        });
      })
    );

    it.effect("that cannot be read can be asked for again", () =>
      Effect.gen(function* () {
        const sam = yield* using;
        const { answer } = sam.home.signIn;
        sam.home.signIn.answer = null;
        yield* sam.open("settings/agents");
        yield* sam.sees("account.agents.loadFailed");
        sam.home.signIn.answer = answer;
        yield* sam.press("common.retry");
        yield* sam.finds(Locator.text("Synthetic Assistant"));
      })
    );

    it.effect("tell of a session that ended, and the phone leaves it", () =>
      Effect.gen(function* () {
        const sam = yield* using;
        sam.home.signIn.answer = () =>
          Response.json({ _tag: "SignedOut" }, { status: 401 });
        yield* sam.open("settings/agents");
        yield* sam.sees("account.welcome.title");
        expect([...sam.home.keychain]).toStrictEqual([]);
      })
    );
  }
);

layer(phone({ os: "ios" }), { buildPerTest: true })("Health", (it) => {
  it.effect("connects from a press, and reads", () =>
    Effect.gen(function* () {
      const sam = yield* using;
      yield* sam.open("settings/health");
      yield* sam.finds(Locator.text("Apple Santé"));
      yield* sam.sees("account.health.status.notConnected");
      yield* sam.press("account.health.connect");
      yield* sam.sees("account.health.status.upToDate");
      yield* sam.finds(labelled(said("account.health.syncNow")));
    })
  );

  it.effect("keeps what must not leave the phone", () =>
    Effect.gen(function* () {
      const sam = yield* using;
      yield* sam.open("settings/health");
      yield* sam.sees("account.health.status.notConnected");
      yield* sam.play.fire(
        labelled(said("account.health.rows.weight")),
        "change",
        { checked: false }
      );
      const store = yield* KeyValueStore.KeyValueStore;
      yield* store.get("gloups.healthPreferences").pipe(
        Effect.map((kept) => Str.includes('"weight":false')(kept ?? "")),
        answers(true)
      );
    })
  );
});

layer(phone({ os: "android" }), { buildPerTest: true })(
  "Health on Android, which has none",
  (it) => {
    it.effect("is not offered, and a link to it goes home", () =>
      Effect.gen(function* () {
        const sam = yield* using;
        yield* sam.finds(labelled(said("home.settings.entries.profile.label")));
        yield* sam.play
          .expect(labelled(said("home.settings.entries.health.label")))
          .toBeAbsent();
        yield* sam.open("settings/health");
        yield* TestHost.settle;
        yield* sam.play.expect(sheets).toHaveCount(0);
      })
    );
  }
);
