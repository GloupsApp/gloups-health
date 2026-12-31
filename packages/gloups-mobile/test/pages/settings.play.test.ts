// The settings, in the whole app over the whole journal.
import { expect, layer } from "@effect/vitest";
import { Account } from "@gloups/domain/Account/Account.aggregate";
import { ChangeKitchen } from "@gloups/domain/Account/ChangeKitchen.command";
import { RecordStoreEvent } from "@gloups/domain/Account/RecordStoreEvent.command";
import { Body } from "@gloups/domain/Body/Body.aggregate";
import { WeighIn } from "@gloups/domain/Body/WeighIn.command";
import { CurrentPerson } from "@gloups/domain/CurrentPerson.context";
import { Day } from "@gloups/domain/Day/Day.aggregate";
import * as Arr from "effect/Array";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Predicate from "effect/Predicate";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import { Locator, TestHost } from "effect/ui/testing";

import { NativeError } from "../../src/native/services/Module.ts";
import { PurchaseCancelled } from "../../src/native/services/Purchases.ts";
import {
  phone,
  sam as person,
  samsHome,
  sheets,
  soon,
} from "../app-on-phone.ts";
import { labelled, withProp } from "../kit/bench.ts";
import { said, saidWith, using } from "../session/person.ts";
import {
  aMoment,
  answers,
  logged,
  now,
  rice,
  setClock,
} from "../sync/journal.ts";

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

layer(phone({ os: "android" }), { buildPerTest: true })(
  "the export of a long journal, on Android",
  (it) => {
    it.effect("says whom to ask, since trying again changes nothing", () =>
      Effect.gen(function* () {
        const days = yield* Day;
        const food = { ...rice, name: Str.repeat("a", 80) };
        yield* Effect.forEach(
          Arr.range(1, 50),
          (index) =>
            days.send(
              logged({ items: Arr.replicate(food, 20), mealId: `m-${index}` })
            ),
          { concurrency: 1, discard: true }
        ).pipe(Effect.provideService(CurrentPerson, { personId: person }));

        const sam = yield* using;
        sam.home.signIn.answer = () =>
          Response.json({ user: { createdAt: "2026-06-01T08:00:00.000Z" } });
        yield* sam.press("home.settings.export.label");
        yield* sam.answers("common.ok");
        expect(alertsOf(sam)).toMatchObject([
          {
            message: saidWith("home.settings.exportFailed.tooLong")({
              email: "hello@gloups.app",
            }),
            title: said("home.settings.exportFailed.title"),
          },
        ]);
      })
    );
  }
);

layer(phone({ os: "ios", purchases: { price: "4,99 €" } }), {
  buildPerTest: true,
})("the paywall", (it) => {
  it.effect("claims nothing was used up when it is not told why", () =>
    Effect.gen(function* () {
      const sam = yield* using;
      yield* sam.open("paywall");
      yield* sam.sees("account.paywall.reasons.settings.body");
    })
  );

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

const cannotReach = NativeError.make({
  cause: "away",
  method: "test",
  module: "RNPurchases",
});

/** The store tells the server that sam pays. */
const pays = Account.use((accounts) =>
  accounts.send(
    RecordStoreEvent.make({
      paidUntil: null,
      person,
      product: "monthly",
      saidAt: 1,
      type: "INITIAL_PURCHASE",
    })
  )
);

for (const [name, refusal, says] of [
  ["that breaks", cannotReach, true],
  ["they back out of", PurchaseCancelled.make({}), false],
] as const) {
  layer(phone({ os: "ios", purchases: { price: "4,99 €", refusal } }), {
    buildPerTest: true,
  })(`a purchase ${name}`, (it) => {
    it.effect(says ? "is told" : "needs no words", () =>
      Effect.gen(function* () {
        const sam = yield* using;
        yield* sam.open("paywall?reason=low");
        yield* sam.press("account.paywall.subscribe");
        const failed = sam.play.expect(
          Locator.text(said("account.paywall.purchaseFailed"))
        );
        yield* says ? soon(failed.toExist()) : failed.toBeAbsent();
        // Either way, it can be tried again.
        yield* sam.press("account.paywall.subscribe");
      })
    );
  });
}

layer(phone({ os: "ios" }), { buildPerTest: true })(
  "a subscription restored",
  (it) => {
    it.effect("is back once the server knows of it", () =>
      Effect.gen(function* () {
        yield* pays;
        const sam = yield* using;
        yield* sam.press("home.settings.links.restore");
        yield* sam.answers("common.ok");
        expect(alertsOf(sam)).toMatchObject([
          { message: said("home.settings.restoreAlert.back") },
        ]);
      })
    );
  }
);

layer(phone({ os: "ios", purchases: { unreachable: cannotReach } }), {
  buildPerTest: true,
})("a store that cannot be reached", (it) => {
  it.effect("is not taken for one that holds nothing", () =>
    Effect.gen(function* () {
      const sam = yield* using;
      yield* sam.press("home.settings.links.restore");
      yield* sam.answers("common.ok");
      expect(alertsOf(sam)).toMatchObject([
        { message: said("home.settings.restoreAlert.unreachableApple") },
      ]);
    })
  );
});

const STORE = "https://apps.example.test/subscriptions";

layer(phone({ os: "ios", purchases: { managementUrl: STORE } }), {
  buildPerTest: true,
})("the page of a subscription", (it) => {
  it.effect("is the store's, and the paywall's when it does not open", () =>
    Effect.gen(function* () {
      yield* pays;
      const sam = yield* using;
      const manage = `${said("home.settings.subscription.manage")}, ${said("home.settings.subscription.paid")}`;
      yield* sam.presses(manage);
      yield* soon(
        Effect.sync(() => sam.device.log()).pipe(
          Effect.filterOrFail(
            Arr.some(
              (one) => Predicate.isTagged(one, "OpenURL") && one.url === STORE
            )
          )
        )
      );
      yield* sam.play.expect(sheets).toHaveCount(0);

      sam.device.setOpenable(() => false);
      yield* sam.presses(manage);
      yield* sam.sees("account.paywall.paid.title");
    })
  );
});

layer(phone({ os: "ios" }), { buildPerTest: true })("the kitchen", (it) => {
  it.effect("goes back to what was saved when a choice is not", () =>
    Effect.gen(function* () {
      const sam = yield* using;
      const vegan = labelled(said("planning.kitchen.diets.vegan"));
      const isPicked = () =>
        sam.play.root.get(vegan).props?.["accessibilityState"];
      yield* sam.open("settings/kitchen");
      yield* sam.finds(vegan);
      const before = isPicked();

      sam.home.unasked.add("ChangeKitchen");
      yield* sam.press("planning.kitchen.diets.vegan");
      yield* sam.sees("account.kitchen.failed");
      expect(before).toMatchObject({ selected: false });
      expect(isPicked()).toStrictEqual(before);
    })
  );

  it.effect("changes nothing of what another phone said meanwhile", () =>
    Effect.gen(function* () {
      const sam = yield* using;
      const peanuts = labelled(said("planning.kitchen.allergies.peanuts"));
      const picked = () =>
        sam.play.root.get(peanuts).props?.["accessibilityState"];
      yield* sam.open("settings/kitchen");
      yield* sam.finds(peanuts);

      // Said on another phone, which this one does not hear of yet.
      sam.home.late.add("Me");
      yield* Account.use((accounts) =>
        accounts.send(
          ChangeKitchen.make({
            change: { allergies: { add: ["peanuts"], remove: [] } },
            person,
          })
        )
      ).pipe(Effect.provideService(CurrentPerson, { personId: person }));
      yield* sam.press("planning.kitchen.diets.vegan");
      yield* soon(
        kitchen.pipe(Effect.filterOrFail(({ diet }) => diet === "vegan"))
      );
      const { allergies } = yield* kitchen;
      expect(allergies).toStrictEqual(["peanuts"]);
      expect(picked()).toMatchObject({ checked: false });

      // Once it hears of anything, it shows both.
      sam.home.late.clear();
      yield* sam.press("account.kitchen.more");
      yield* soon(
        Effect.sync(() => expect(picked()).toMatchObject({ checked: true }))
      );
    })
  );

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
        {
          value: " coriandre ",
        }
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
const savedGoal = Body.use((bodies) =>
  Effect.map(bodies.get(Body.ref(person)), ({ profile }) => profile?.goal)
);
const isGoal = (expected: string) => (saved: string | undefined) =>
  saved === expected;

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

  it.effect("keeps the weight that came while they changed their goal", () =>
    Effect.gen(function* () {
      yield* setClock;
      const sam = yield* using;
      yield* sam.open("settings/profile");
      yield* sam.presses(goal("maintain"));

      const bodies = yield* Body;
      yield* bodies
        .send(WeighIn.make({ at: now + 60_000, kg: 72, person }))
        .pipe(Effect.provideService(CurrentPerson, { personId: person }));
      yield* sam.finds(Locator.text(/, 72,0\skg$/u));
      yield* sam.press("common.save");
      yield* soon(sam.play.expect(sheets).toHaveCount(0));

      const { profile, weighIns } = yield* bodies.get(Body.ref(person));
      expect(profile).toMatchObject({ goal: "maintain", weightKg: 72 });
      expect(Arr.map(weighIns, ({ kg }) => kg)).toStrictEqual([75, 72]);
    })
  );

  it.effect("saves no weight of before when the newest has not come", () =>
    Effect.gen(function* () {
      yield* setClock;
      const sam = yield* using;
      yield* sam.open("settings/profile");
      yield* sam.presses(goal("maintain"));

      // Weighed on another phone, which this one does not hear of.
      sam.home.late.add("BodySheet");
      const bodies = yield* Body;
      yield* bodies
        .send(WeighIn.make({ at: now + 60_000, kg: 72, person }))
        .pipe(Effect.provideService(CurrentPerson, { personId: person }));
      yield* sam.press("common.save");
      const saved = Effect.map(
        bodies.get(Body.ref(person)),
        ({ profile }) => profile
      );
      yield* soon(
        saved.pipe(
          Effect.filterOrFail((profile) => profile?.goal === "maintain")
        )
      );
      // The page stays while Today would still show the goal of before.
      yield* TestClock.adjust("5 seconds");
      yield* sam.play.expect(sheets).toHaveCount(1);
      yield* TestClock.adjust("5 seconds");
      yield* soon(sam.play.expect(sheets).toHaveCount(0));

      const { profile, weighIns } = yield* bodies.get(Body.ref(person));
      expect(profile).toMatchObject({ goal: "maintain", weightKg: 72 });
      expect(Arr.map(weighIns, ({ kg }) => kg)).toStrictEqual([75, 72]);
    })
  );

  it.effect("stays open over what they changed while it was saved", () =>
    Effect.gen(function* () {
      yield* setClock;
      const sam = yield* using;
      yield* sam.open("settings/profile");
      yield* sam.presses(goal("maintain"));
      sam.home.late.add("BodySheet");
      yield* sam.press("common.save");
      yield* soon(savedGoal.pipe(Effect.filterOrFail(isGoal("maintain"))));
      yield* TestClock.adjust("2 seconds");
      yield* sam.presses(goal("gain"));
      yield* TestClock.adjust("10 seconds");
      yield* sam.play.expect(sheets).toHaveCount(1);

      // It is still theirs to lose, or to save.
      yield* sam.press("common.cancel");
      yield* sam.answers("common.continue");
      expect(alertsOf(sam)).toHaveLength(1);
      sam.home.late.clear();
      yield* sam.press("common.save");
      yield* soon(sam.play.expect(sheets).toHaveCount(0));
      yield* savedGoal.pipe(answers("gain"));
    })
  );

  it.effect("keeps a change undone before the server's answer came", () =>
    Effect.gen(function* () {
      yield* setClock;
      const sam = yield* using;
      const replied = yield* Deferred.make<void>();
      sam.home.network.slow.set("SaveProfile", Deferred.await(replied));
      yield* sam.open("settings/profile");
      yield* sam.presses(goal("maintain"));
      yield* sam.press("common.save");
      yield* soon(savedGoal.pipe(Effect.filterOrFail(isGoal("maintain"))));
      yield* sam.presses(goal("lose"));
      // The sheet tells of the goal before the save is answered.
      yield* aMoment;
      yield* TestHost.settle;
      yield* Deferred.succeed(replied, undefined);
      yield* aMoment;
      yield* TestHost.settle;

      yield* sam.play.expect(sheets).toHaveCount(1);
      expect(
        sam.play.root.get(labelled(goal("lose"))).props?.["accessibilityState"]
      ).toMatchObject({ selected: true });
      yield* sam.press("common.save");
      yield* soon(sam.play.expect(sheets).toHaveCount(0));
      yield* savedGoal.pipe(answers("lose"));
    })
  );

  it.effect("closes without a question once the server took the changes", () =>
    Effect.gen(function* () {
      yield* setClock;
      const sam = yield* using;
      yield* sam.open("settings/profile");
      yield* sam.presses(goal("maintain"));
      sam.home.late.add("BodySheet");
      yield* sam.press("common.save");
      yield* soon(savedGoal.pipe(Effect.filterOrFail(isGoal("maintain"))));
      yield* TestClock.adjust("2 seconds");
      yield* sam.play.expect(sheets).toHaveCount(1);
      yield* sam.press("common.cancel");
      yield* sam.play.expect(sheets).toHaveCount(0);
      expect(alertsOf(sam)).toStrictEqual([]);
    })
  );

  it.effect("says when it was not saved, and keeps what they changed", () =>
    Effect.gen(function* () {
      yield* setClock;
      const sam = yield* using;
      sam.home.unasked.add("SaveProfile");
      yield* sam.open("settings/profile");
      yield* sam.presses(goal("maintain"));
      yield* sam.press("common.save");
      yield* sam.sees("account.profile.failed");
      yield* sam.play.expect(sheets).toHaveCount(1);

      sam.home.unasked.clear();
      yield* sam.press("common.save");
      yield* soon(sam.play.expect(sheets).toHaveCount(0));
      const bodies = yield* Body;
      const { profile } = yield* bodies.get(Body.ref(person));
      expect(profile?.goal).toBe("maintain");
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

      // Health never tells what was refused: the way to look is always there.
      yield* sam.sees("account.health.nothing");
      yield* sam.press("common.openSettings");
      expect(sam.device.log()).toContainEqual({ _tag: "OpenSettings" });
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
        {
          checked: false,
        }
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
