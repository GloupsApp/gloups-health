import { expect, layer } from "@effect/vitest";
import { Account } from "@gloups/domain/Account/Account.aggregate";
import { GiveHealthConsent } from "@gloups/domain/Account/GiveHealthConsent.command";
import { Body } from "@gloups/domain/Body/Body.aggregate";
import { WeighIn } from "@gloups/domain/Body/WeighIn.command";
import { CurrentPerson } from "@gloups/domain/CurrentPerson.context";
import { PersonId } from "@gloups/domain/Person.id";
import { DAY_MS } from "@gloups/domain/rules/calendar";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Predicate from "effect/Predicate";
import * as TestClock from "effect/testing/TestClock";
import { Locator } from "effect/ui/testing";

import { POLICY } from "../../src/session/services/policy-notice.ts";
import { CONSENT_VERSION } from "../../src/sync/consent.ts";
import {
  type Home,
  kept,
  newHome,
  phone,
  samsHome,
  sheets,
  soon,
} from "../app-on-phone.ts";
import { called } from "../days/locate.ts";
import { labelled } from "../kit/bench.ts";
import { answers, now, setClock } from "../sync/journal.ts";
import { said, saidWith, using } from "./person.ts";
import { accepted } from "./server.ts";

const answeredBy =
  (account: { readonly id: string; readonly email: string }) => (): Home => {
    const home = newHome();
    home.signIn.answer = () => accepted(account);

    return { ...home, stored: {} };
  };

const ada = { email: "ada@example.test", id: "ada" };

const rate = (kg: string) =>
  saidWith("account.onboarding.goal.rate")({ rate: kg });

const signUp = Effect.fnUntraced(function* ({
  press,
  types,
}: Effect.Success<typeof using>) {
  yield* press("account.welcome.start");
  yield* types("account.signIn.email", ada.email);
  yield* types("account.signIn.password", "synthetic-password-1");
  yield* press("account.signIn.submit.signUp");
});

const adasProfile = Body.use((bodies) =>
  Effect.map(
    bodies.get(Body.ref(PersonId.make("ada"))),
    ({ profile }) => profile
  )
);

/** Presses Finish on a phone that hears of nothing the server then holds. */
const finishUnheard = Effect.fnUntraced(function* (
  phoneOf: Effect.Success<typeof using>
) {
  const { home, press, sees } = phoneOf;
  yield* signUp(phoneOf);
  yield* press("account.consent.accept");
  yield* press("common.continue");
  yield* press("common.continue");
  yield* sees("account.onboarding.goal.title");
  home.late.add("BodySheet");
  yield* press("account.onboarding.finish");
  yield* soon(adasProfile.pipe(Effect.filterOrFail(Predicate.isNotNull)));
  yield* TestClock.adjust("2 seconds");
});

layer(phone({ home: answeredBy(ada), os: "ios" }), { buildPerTest: true })(
  "someone new",
  (it) => {
    it.effect("agrees, says who they are, and finds their day", () =>
      Effect.gen(function* () {
        const phoneOf = yield* using;
        const { home, press, sees } = phoneOf;
        yield* signUp(phoneOf);

        yield* sees("account.consent.title");
        yield* press("account.consent.accept");
        yield* sees("account.onboarding.who.title");
        yield* press("common.continue");
        yield* press("common.continue");
        yield* sees("account.onboarding.goal.title");
        yield* press("account.onboarding.finish");
        yield* sees("account.dailyGoal");
        yield* TestClock.adjust("1 second");

        yield* press("home.tabs.addMeal");
        expect(home.keychain.get("gloups.session")).toBe(kept("ada"));
        const bodies = yield* Body;
        const { profile } = yield* bodies.get(Body.ref(PersonId.make("ada")));
        expect(profile).toMatchObject({ goal: "lose", heightCm: 175 });
        // The store has to know whom a purchase unlocks.
        expect(home.told).toContain("in ada");
      })
    );

    it.effect("is shown no goal but their own, however late it comes", () =>
      Effect.gen(function* () {
        yield* setClock;
        const phoneOf = yield* using;
        const { finds, home, play, sees } = phoneOf;
        const person = PersonId.make("ada");
        const bodies = yield* Body;
        // The server takes the profile, and the phone does not hear of it yet.
        yield* finishUnheard(phoneOf);
        yield* sees("account.onboarding.goal.title");

        // It is not held there for ever, but no other goal stands in.
        yield* TestClock.adjust("10 seconds");
        yield* TestClock.adjust("1 second");
        yield* finds(labelled(said("home.today.loading")));
        yield* play.expect(called(/2\s000/u)).toBeAbsent();
        expect(home.widget.day).toBeUndefined();

        home.late.clear();
        yield* bodies
          .send(WeighIn.make({ at: now + 60_000, kg: 74, person }))
          .pipe(Effect.provideService(CurrentPerson, { personId: person }));
        yield* finds(
          called(saidWith("home.ring.goalLabel")({ kcal: "1 772" }))
        );
      })
    );

    it.effect("is not sent on with an answer changed after Finish", () =>
      Effect.gen(function* () {
        yield* setClock;
        const phoneOf = yield* using;
        const { finds, home, press, presses, sees } = phoneOf;
        yield* finishUnheard(phoneOf);
        yield* presses(rate("0,25"));
        yield* TestClock.adjust("10 seconds");
        yield* TestClock.adjust("1 second");
        yield* sees("account.onboarding.goal.title");

        home.late.clear();
        yield* press("account.onboarding.finish");
        yield* sees("account.dailyGoal");
        // Nor by one changed over the figure it ends on.
        yield* presses(rate("0,5"));
        yield* TestClock.adjust("1 second");
        yield* sees("account.onboarding.goal.title");

        yield* presses(rate("0,25"));
        yield* press("account.onboarding.finish");
        yield* sees("account.dailyGoal");
        yield* TestClock.adjust("1 second");
        yield* finds(labelled(said("home.tabs.addMeal")));
        const profile = yield* adasProfile;
        expect(profile?.rateKgPerWeek).toBe(0.25);
      })
    );

    it.effect("cannot step back from a profile that is being saved", () =>
      Effect.gen(function* () {
        yield* setClock;
        const phoneOf = yield* using;
        yield* finishUnheard(phoneOf);
        expect(
          phoneOf.play.root.get(labelled(said("common.back"))).props
        ).toMatchObject({ accessibilityState: { disabled: true } });
      })
    );

    it.effect("is told when the server never answers, and tries again", () =>
      Effect.gen(function* () {
        const phoneOf = yield* using;
        const { home, press, sees } = phoneOf;
        yield* signUp(phoneOf);
        yield* press("account.consent.accept");
        yield* press("common.continue");
        yield* press("common.continue");
        yield* sees("account.onboarding.goal.title");
        home.silent.add("SaveProfile");
        yield* press("account.onboarding.finish");
        yield* TestClock.adjust("31 seconds");
        yield* sees("account.onboarding.saveFailed");

        home.silent.clear();
        yield* press("account.onboarding.finish");
        yield* sees("account.dailyGoal");
      })
    );

    it.effect("is told when their day does not come, and asks again", () =>
      Effect.gen(function* () {
        yield* setClock;
        const phoneOf = yield* using;
        const { finds, play, press, sees } = phoneOf;
        yield* finishUnheard(phoneOf);
        yield* TestClock.adjust("10 seconds");
        yield* TestClock.adjust("1 second");
        yield* finds(labelled(said("home.today.loading")));
        yield* play
          .expect(Locator.text(said("home.today.trouble.title")))
          .toBeAbsent();
        yield* TestClock.adjust("3 seconds");
        yield* sees("home.today.trouble.server");
        yield* press("common.retry");
        yield* finds(called(/^Objectif du jour, /u));
      })
    );

    it.effect("starts on a pace that does not warn, until they pick one", () =>
      Effect.gen(function* () {
        yield* setClock;
        const phoneOf = yield* using;
        const { play, press, presses, sees } = phoneOf;
        const tooFast = Locator.text(/^C'est plus d'un quart/u);
        yield* signUp(phoneOf);
        yield* press("account.consent.accept");
        yield* press("account.sex.female");
        yield* press("common.continue");
        yield* press("common.continue");
        yield* sees("account.onboarding.goal.title");
        const isPicked = (kg: string) =>
          play.root.get(labelled(rate(kg))).props?.["accessibilityState"];
        expect(isPicked("0,25")).toMatchObject({ selected: true });
        yield* play.expect(tooFast).toBeAbsent();

        yield* presses(rate("0,5"));
        yield* play.expect(tooFast).toExist();
        yield* press("common.back");
        yield* play.fire(
          labelled(
            saidWith("account.onboarding.inCentimeters")({
              label: said("account.measure.height"),
            })
          ),
          "input",
          { value: "174" }
        );
        yield* press("common.continue");
        expect(isPicked("0,5")).toMatchObject({ selected: true });
      })
    );

    it.effect("aims under their own weight, whatever it is", () =>
      Effect.gen(function* () {
        yield* setClock;
        const phoneOf = yield* using;
        const { play, press, sees } = phoneOf;
        const types = (key: string, value: string) =>
          play.fire(labelled(key), "endEditing", { value });
        const target = labelled(
          said("account.onboarding.goal.targetWeightKilos")
        );
        const weight = saidWith("account.onboarding.inKilos")({
          label: said("account.measure.weight"),
        });
        const finish = () =>
          play.root.get(labelled(said("account.onboarding.finish"))).props?.[
            "accessibilityState"
          ];
        yield* signUp(phoneOf);
        yield* press("account.consent.accept");
        yield* press("common.continue");
        yield* types(weight, "68");
        yield* press("common.continue");
        yield* sees("account.onboarding.goal.title");
        expect(play.root.get(target).props?.["value"]).toBe("63");

        // One they typed stays theirs, and has to be on the way.
        yield* types(said("account.onboarding.goal.targetWeightKilos"), "66");
        yield* press("common.back");
        yield* types(weight, "65");
        yield* press("common.continue");
        yield* play
          .expect(
            Locator.text(
              saidWith("account.onboarding.hints.aimLower")({ kg: "65" })
            )
          )
          .toExist();
        expect(finish()).toMatchObject({ disabled: true });
      })
    );

    it.effect.each(["57", "50"])(
      "is offered no loss from %s kg at 175 cm, and told what to pick",
      (kg) =>
        Effect.gen(function* () {
          const phoneOf = yield* using;
          const { finds, play, press, sees } = phoneOf;
          const target = labelled(
            said("account.onboarding.goal.targetWeightKilos")
          );
          const finish = () =>
            play.root.get(labelled(said("account.onboarding.finish"))).props;
          yield* signUp(phoneOf);
          yield* press("account.consent.accept");
          yield* press("common.continue");
          yield* play.fire(
            labelled(
              saidWith("account.onboarding.inKilos")({
                label: said("account.measure.weight"),
              })
            ),
            "endEditing",
            { value: kg }
          );
          yield* press("common.continue");
          yield* finds(
            Locator.text(
              saidWith("account.onboarding.goal.nothingToLose")({ floor: 57 })
            )
          );
          yield* play.expect(target).toBeAbsent();
          expect(finish()).toMatchObject({
            accessibilityState: { disabled: true },
          });

          yield* play.fire(
            Locator.text(said("account.onboarding.goals.maintain.label")),
            "press",
            { x: 0, y: 0 }
          );
          expect(finish()).toMatchObject({
            accessibilityState: { disabled: false },
          });
          yield* press("account.onboarding.finish");
          yield* sees("account.dailyGoal");
        })
    );

    it.effect("is offered no loss while she is expecting", () =>
      Effect.gen(function* () {
        const phoneOf = yield* using;
        const { play, press, sees } = phoneOf;
        yield* signUp(phoneOf);
        yield* press("account.consent.accept");
        yield* press("account.sex.female");
        yield* press("account.onboarding.who.expecting");
        yield* press("common.continue");
        yield* press("common.continue");

        yield* sees("account.onboarding.goal.expecting");
        yield* sees("account.onboarding.goals.maintain.label");
        yield* play
          .expect(Locator.text(said("account.onboarding.goals.lose.label")))
          .toBeAbsent();
      })
    );

    it.effect("opens no link over the set-up", () =>
      Effect.gen(function* () {
        const phoneOf = yield* using;
        const { open, play, press, sees } = phoneOf;
        yield* signUp(phoneOf);
        yield* sees("account.consent.title");
        yield* open("activity");
        yield* play.expect(sheets).toHaveCount(0);

        yield* press("account.consent.accept");
        yield* sees("account.onboarding.who.title");
        yield* open("activity");
        yield* play.expect(sheets).toHaveCount(0);
        yield* sees("account.onboarding.who.title");

        // Signed in still, on the page the set-up began from.
        yield* press("common.back");
        yield* sees("account.welcome.title");
        yield* open("activity");
        yield* play.expect(sheets).toHaveCount(0);
      })
    );

    it.effect("steps back from the consent, and forward to it again", () =>
      Effect.gen(function* () {
        const phoneOf = yield* using;
        const { press, sees } = phoneOf;
        yield* signUp(phoneOf);
        yield* press("account.consent.decline");
        yield* sees("account.welcome.title");
        yield* press("account.welcome.start");
        yield* sees("account.consent.title");
      })
    );

    it.effect("hears why the server refused, and tries again", () =>
      Effect.gen(function* () {
        const phoneOf = yield* using;
        const { home, press, sees } = phoneOf;
        const { answer } = home.signIn;
        home.signIn.answer = () =>
          Response.json({ code: "USER_ALREADY_EXISTS" }, { status: 422 });
        yield* signUp(phoneOf);
        yield* sees("account.signIn.troubles.address_taken");
        expect([...home.keychain]).toStrictEqual([]);

        home.signIn.answer = answer;
        yield* press("account.signIn.submit.signUp");
        yield* sees("account.consent.title");
      })
    );

    it.effect("is told of a short password before the server is", () =>
      Effect.gen(function* () {
        const { home, press, play, types } = yield* using;
        yield* press("account.welcome.start");
        yield* press("account.signIn.submit.signUp");
        yield* play
          .expect(Locator.text(said("account.signIn.emptyFields")))
          .toExist();
        yield* types("account.signIn.email", ada.email);
        yield* types("account.signIn.password", "short");
        yield* press("account.signIn.submit.signUp");

        yield* play
          .expect(
            Locator.text(
              saidWith("account.signIn.troubles.password_too_short")({ min: 8 })
            )
          )
          .toExist();
        expect(home.signIn.asked).toStrictEqual([]);
      })
    );

    it.effect("opens no link before they are signed in", () =>
      Effect.gen(function* () {
        const { open, play, sees } = yield* using;
        yield* sees("account.welcome.title");
        yield* open("week");
        yield* play.expect(sheets).toHaveCount(0);
        yield* sees("account.welcome.title");
      })
    );
  }
);

layer(phone({ home: answeredBy(ada), os: "android" }), { buildPerTest: true })(
  "someone new, on Android",
  (it) => {
    it.effect("goes one step back with the system's Back", () =>
      Effect.gen(function* () {
        const phoneOf = yield* using;
        const { device, press, sees } = phoneOf;
        const isLeft = () => Arr.some(device.log(), Predicate.isTagged("Exit"));
        const back = Effect.sync(device.pressBack);
        yield* press("account.welcome.start");
        yield* sees("account.signIn.title.signUp");
        yield* back;
        yield* sees("account.welcome.title");

        yield* signUp(phoneOf);
        yield* sees("account.consent.title");
        yield* back;
        yield* sees("account.welcome.title");
        yield* press("account.welcome.start");
        yield* press("account.consent.accept");
        yield* press("common.continue");
        yield* sees("account.onboarding.body.title");

        yield* back;
        yield* sees("account.onboarding.who.title");
        yield* back;
        yield* sees("account.welcome.title");
        expect(isLeft()).toBe(false);
      })
    );
  }
);

/** Who agreed, and closed the app before they said who they are. */
const halfway = (): Home => {
  const home = newHome();
  home.keychain.set("gloups.session", kept("ada"));

  return home;
};

layer(phone({ home: halfway, os: "ios" }), { buildPerTest: true })(
  "someone who stopped halfway",
  (it) => {
    it.effect("is not asked to agree again", () =>
      Effect.gen(function* () {
        const person = PersonId.make("ada");
        const accounts = yield* Account;
        yield* accounts
          .send(GiveHealthConsent.make({ person, version: CONSENT_VERSION }))
          .pipe(Effect.provideService(CurrentPerson, { personId: person }));
        const { play, sees } = yield* using;

        yield* sees("account.onboarding.who.title");
        yield* play
          .expect(Locator.text(said("account.consent.title")))
          .toBeAbsent();
      })
    );
  }
);

const samAgain = { email: "sam@example.test", id: "sam" };

layer(phone({ home: answeredBy(samAgain), os: "ios" }), {
  buildPerTest: true,
})("someone who has a journal", (it) => {
  it.effect("goes straight to their day", () =>
    Effect.gen(function* () {
      const { play, press, types } = yield* using;
      yield* press("account.welcome.haveAccount");
      yield* types("account.signIn.email", samAgain.email);
      yield* types("account.signIn.password", "synthetic");
      yield* press("account.signIn.submit.signIn");
      yield* soon(play.expect(labelled(said("home.tabs.addMeal"))).toExist());
    })
  );
});

/** A phone whose server knows sam no more. */
const ended = (): Home => {
  const home = samsHome();
  home.refused.add("sam");

  return { ...home, stored: { "gloups.p.sam.outbox": "{}" } };
};

for (const os of ["ios", "android"] as const) {
  layer(phone({ home: ended, os }), { buildPerTest: true })(
    `a session the server ended, on ${os}`,
    (it) => {
      it.effect("returns to the welcome with nothing of it left", () =>
        Effect.gen(function* () {
          const { home, open, play, sees } = yield* using;
          yield* open("week");
          yield* sees("account.welcome.title");

          expect([...home.keychain]).toStrictEqual([]);
          yield* play.expect(sheets).toHaveCount(0);
          const store = yield* KeyValueStore.KeyValueStore;
          yield* store.keys.pipe(answers([]));
        })
      );
    }
  );
}

const locked = (): Home => ({ ...samsHome(), lock: { isClosed: true } });

layer(phone({ home: locked, os: "ios" }), { buildPerTest: true })(
  "a phone that is locked as the app starts",
  (it) => {
    it.effect("keeps everything, and opens once it is unlocked", () =>
      Effect.gen(function* () {
        const { device, home, play, press, sees } = yield* using;
        yield* sees("common.unavailable");
        yield* press("common.retry");
        yield* sees("common.unavailable");
        expect(home.keychain.size).toBe(1);

        home.lock.isClosed = false;
        device.setAppState("background");
        device.setAppState("active");
        yield* soon(play.expect(labelled(said("home.tabs.addMeal"))).toExist());
      })
    );
  }
);

const told = ({ device }: Effect.Success<typeof using>) =>
  Arr.filter(device.log(), Predicate.isTagged("Alert")).length;

const untold = (): Home => ({ ...samsHome(), stored: {} });

/** The day after the policy changed. */
const changed = TestClock.setTime(Date.parse(POLICY) + DAY_MS);

layer(phone({ home: untold, os: "ios" }), { buildPerTest: true })(
  "someone who agreed to the policy of before",
  (it) => {
    it.effect("is told once that it changed, and can read it", () =>
      Effect.gen(function* () {
        yield* changed;
        // One launch, which closes with its scope, then another.
        yield* Effect.gen(function* () {
          const phoneOf = yield* using;
          yield* soon(
            Effect.sync(() => told(phoneOf)).pipe(
              Effect.filterOrFail((count) => count === 1)
            )
          );
          yield* phoneOf.answers("account.policy.read");
          expect(phoneOf.device.log()).toContainEqual({
            _tag: "OpenURL",
            url: "https://gloups.app/privacy",
          });
        }).pipe(Effect.scoped);

        const phoneOf = yield* using;
        yield* phoneOf.press("home.tabs.addMeal");
        expect(told(phoneOf)).toBe(1);
      })
    );

    it.effect("is not told again once they left and came back", () =>
      Effect.gen(function* () {
        yield* changed;
        const phoneOf = yield* using;
        const { answers: answer, home, press, presses, sees, types } = phoneOf;
        yield* soon(
          Effect.sync(() => told(phoneOf)).pipe(
            Effect.filterOrFail((count) => count === 1)
          )
        );
        yield* answer("common.ok");
        yield* presses(
          `${said("home.settings.signOut.label")}, sam@example.test`
        );
        yield* answer("home.settings.signOut.label");
        yield* sees("account.welcome.title");

        home.signIn.answer = () => accepted(samAgain);
        yield* press("account.welcome.haveAccount");
        yield* types("account.signIn.email", samAgain.email);
        yield* types("account.signIn.password", "synthetic");
        yield* press("account.signIn.submit.signIn");
        yield* press("home.tabs.addMeal");
        // The notice, and the question of signing out.
        expect(told(phoneOf)).toBe(2);
      })
    );

    it.effect("is told nothing before the day it changes", () =>
      Effect.gen(function* () {
        // The app was installed again, minutes after they agreed.
        yield* setClock;
        const phoneOf = yield* using;
        yield* phoneOf.press("home.tabs.addMeal");
        expect(told(phoneOf)).toBe(0);
      })
    );
  }
);

layer(phone({ agreed: { at: Date.parse(POLICY) }, home: untold, os: "ios" }), {
  buildPerTest: true,
})("someone who agreed to the policy of today, on another phone", (it) => {
  it.effect("is not told that it changed", () =>
    Effect.gen(function* () {
      yield* changed;
      const phoneOf = yield* using;
      yield* phoneOf.press("home.tabs.addMeal");
      expect(told(phoneOf)).toBe(0);
    })
  );
});

layer(
  phone({
    home: answeredBy(samAgain),
    os: "ios",
    sheets: { google: "google-token" },
  }),
  { buildPerTest: true }
)("someone who signs in with Google", (it) => {
  it.effect("is known by the token of Google", () =>
    Effect.gen(function* () {
      const { home, play, press } = yield* using;
      yield* press("account.welcome.haveAccount");
      yield* press("account.google.continue");
      yield* soon(play.expect(labelled(said("home.tabs.addMeal"))).toExist());
      expect(home.signIn.asked[0]).toMatchObject({
        body: '{"idToken":{"token":"google-token"},"provider":"google"}',
        url: "https://api.example.test/api/auth/sign-in/social",
      });
    })
  );
});

const scale = {
  birthYear: 1985,
  heightCm: 181.4,
  sex: "female",
  weightKg: 68,
} as const;

layer(
  phone({
    health: { body: scale },
    home: answeredBy(ada),
    os: "ios",
  }),
  { buildPerTest: true }
)("someone whose Health knows their body", (it) => {
  it.effect("is not asked twice, and hears when nothing was saved", () =>
    Effect.gen(function* () {
      yield* setClock;
      const phoneOf = yield* using;
      const { home, play, press, sees } = phoneOf;
      yield* signUp(phoneOf);
      yield* press("account.consent.accept");
      // One way on, to Health's own sheet: nobody has to press it.
      yield* sees("account.onboarding.healthCard.body");
      yield* play.expect(labelled(said("common.later"))).toBeAbsent();
      yield* press("account.onboarding.healthCard.connect");
      yield* sees("account.onboarding.who.notExpecting");
      yield* press("common.continue");
      yield* press("common.continue");
      yield* sees("account.onboarding.goal.title");

      // The sources open over the last step, which keeps every answer.
      yield* press("details.sources.title");
      yield* sees("details.sources.notMedical");
      yield* press("common.close");
      yield* play.expect(sheets).toHaveCount(0);

      home.unasked.add("SaveProfile");
      yield* press("account.onboarding.finish");
      yield* sees("account.onboarding.saveFailed");

      home.unasked.clear();
      yield* press("account.onboarding.finish");
      yield* sees("account.dailyGoal");
      const bodies = yield* Body;
      const { profile } = yield* bodies.get(Body.ref(PersonId.make("ada")));
      expect(profile).toMatchObject({
        birthYear: 1985,
        heightCm: 181,
        sex: "female",
        weightKg: 68,
      });
    })
  );
});
