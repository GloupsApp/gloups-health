import { expect, layer } from "@effect/vitest";
import { Body } from "@gloups/domain/Body/Body.aggregate";
import { PersonId } from "@gloups/domain/Person.id";
import * as Effect from "effect/Effect";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as TestClock from "effect/testing/TestClock";
import { Locator } from "effect/ui/testing";

import { t } from "../../src/i18n/index.ts";
import {
  app,
  type Home,
  kept,
  newHome,
  phone,
  samsHome,
  sheets,
  soon,
} from "../app-on-phone.ts";
import { labelled } from "../kit/bench.ts";
import { answers } from "../sync/journal.ts";
import { accepted } from "./server.ts";

const touch = { x: 0, y: 0 };

/** What the phone, which reads French, says for `key`. */
const said = (key: string) => t("fr", key as never);

const entering = Effect.gen(function* () {
  const { device, home, open, play } = yield* app;
  const sees = (what: Locator.Locator) => soon(play.expect(what).toExist());

  return {
    device,
    home,
    open,
    play,
    press: (key: string) =>
      sees(labelled(said(key))).pipe(
        Effect.andThen(play.fire(labelled(said(key)), "press", touch))
      ),
    sees: (key: string) => sees(Locator.text(said(key))),
    types: (key: string, value: string) =>
      play.fire(labelled(said(key)), "input", { value }),
  };
});

const answeredBy =
  (account: { readonly id: string; readonly email: string }) => (): Home => {
    const home = newHome();
    home.signIn.answer = () => accepted(account);

    return home;
  };

const ada = { email: "ada@example.test", id: "ada" };

const signUp = Effect.fnUntraced(function* ({
  press,
  types,
}: Effect.Success<typeof entering>) {
  yield* press("account.welcome.start");
  yield* types("account.signIn.email", ada.email);
  yield* types("account.signIn.password", "synthetic-password-1");
  yield* press("account.signIn.submit.signUp");
});

layer(phone({ home: answeredBy(ada), os: "ios" }), { buildPerTest: true })(
  "someone new",
  (it) => {
    it.effect("agrees, says who they are, and finds their day", () =>
      Effect.gen(function* () {
        const phoneOf = yield* entering;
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
      })
    );

    it.effect("steps back from the consent, and forward to it again", () =>
      Effect.gen(function* () {
        const phoneOf = yield* entering;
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
        const phoneOf = yield* entering;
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
        const { home, press, play, types } = yield* entering;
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
              t("fr", "account.signIn.troubles.password_too_short", { min: 8 })
            )
          )
          .toExist();
        expect(home.signIn.asked).toStrictEqual([]);
      })
    );

    it.effect("opens no link before they are signed in", () =>
      Effect.gen(function* () {
        const { open, play, sees } = yield* entering;
        yield* sees("account.welcome.title");
        yield* open("week");
        yield* play.expect(sheets).toHaveCount(0);
        yield* sees("account.welcome.title");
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
      const { play, press, types } = yield* entering;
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
          const { home, open, play, sees } = yield* entering;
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
        const { device, home, play, press, sees } = yield* entering;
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
