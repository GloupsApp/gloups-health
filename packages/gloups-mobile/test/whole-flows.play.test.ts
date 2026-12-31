import { expect, layer } from "@effect/vitest";
import { CurrentPerson } from "@gloups/domain/CurrentPerson.context";
import { Day } from "@gloups/domain/Day/Day.aggregate";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { PersonId } from "@gloups/domain/Person.id";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Predicate from "effect/Predicate";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import { Locator, TestHost } from "effect/ui/testing";
import { afterEach, beforeEach, vi } from "vitest";

import { type Home, newHome, phone, sam } from "./app-on-phone.ts";
import { framesByHand } from "./drawings/phone-frames.ts";
import { labelled, withProp } from "./kit/bench.ts";
import { said, saidWith, using } from "./session/person.ts";
import { accepted } from "./session/server.ts";
import { answers, date, eventually, logged, setClock } from "./sync/journal.ts";

beforeEach(() => {
  framesByHand();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

type Using = Effect.Success<typeof using>;

const ada = PersonId.make("ada");

/** What the server holds of the day, for each of them. */
const titlesOf = (person: PersonId) =>
  Effect.flatMap(Day, (days) =>
    Effect.map(days.get(dayOf(person, date)), ({ meals }) =>
      Arr.map(meals, ({ title }) => title)
    )
  );

/** What is being read of the day, in the words it was asked with. */
const readingOf = (person: PersonId) =>
  Effect.flatMap(Day, (days) =>
    Effect.map(days.get(dayOf(person, date)), ({ reading }) =>
      Arr.map(reading, ({ aim }) =>
        Predicate.isTagged(aim, "NewMeal") &&
        Predicate.isTagged(aim.evidence, "Words")
          ? aim.evidence.text
          : null
      )
    )
  );

const allowed = () => Promise.resolve({ canAskAgain: true, granted: true });

/** Someone new signs up, agrees, and says who they are. */
const signUp = Effect.fnUntraced(function* ({
  home,
  press,
  sees,
  types,
}: Using) {
  home.signIn.answer = () => accepted();
  yield* press("account.welcome.start");
  yield* types("account.signIn.email", "ada@example.test");
  yield* types("account.signIn.password", "synthetic-password-1");
  yield* press("account.signIn.submit.signUp");
  yield* press("account.consent.accept");
  yield* press("common.continue");
  yield* press("common.continue");
  yield* press("account.onboarding.finish");
  yield* sees("account.dailyGoal");
  yield* TestClock.adjust("1 second");
});

/** Logs a feta by hand, as the phone has no camera to show. */
const logsFeta = Effect.fnUntraced(function* ({
  finds,
  play,
  press,
  types,
}: Using) {
  /** A button whose words are all it says of itself. */
  const taps = (key: string) => {
    const words = Locator.text(said(key));

    return Effect.andThen(
      finds(words),
      play.fire(words, "press", { x: 0, y: 0 })
    );
  };

  yield* press("home.tabs.addMeal");
  yield* press("logging.camera.writeInstead");
  yield* taps("logging.log.manual");
  yield* taps("logging.addFoodSheet.typeValues");
  yield* finds(labelled(said("logging.addFoodSheet.fields.food")));
  yield* types("logging.addFoodSheet.fields.food", "Feta");
  yield* types("logging.addFoodSheet.fields.quantity", "100");
  yield* types("logging.addFoodSheet.fields.calories", "264");
  yield* press("logging.addFoodSheet.add");
  yield* press("logging.manual.save");
  yield* finds(Locator.text("Feta"));
});

const empty = (): Home => ({ ...newHome(), stored: {} });

for (const os of ["ios", "android"] as const) {
  layer(phone({ home: empty, os }), { buildPerTest: true })(
    `someone new, on ${os}`,
    (it) => {
      it.effect("signs up, and logs their first meal", () =>
        Effect.gen(function* () {
          yield* setClock;
          const person = yield* using;
          yield* signUp(person);
          yield* logsFeta(person);
          yield* eventually(titlesOf(ada), ["Feta"]);
        })
      );
    }
  );

  layer(phone({ os }), { buildPerTest: true })(`sam, on ${os}`, (it) => {
    it.effect("has the words they sent read, and never those of a link", () =>
      Effect.gen(function* () {
        yield* setClock;
        vi.stubGlobal("expo", {
          modules: { ExpoCamera: { getCameraPermissionsAsync: allowed } },
        });
        const { finds, open, press, types } = yield* using;
        yield* open("camera");
        yield* press("logging.camera.describeLabel");
        yield* types("logging.log.inputLabel", "a bowl of rice");
        yield* press("logging.camera.analyseMeal");
        yield* eventually(readingOf(sam), ["a bowl of rice"]);

        yield* open("log?q=soup");
        yield* finds(withProp("value")("soup"));
        yield* TestClock.adjust("1 minute");
        yield* readingOf(sam).pipe(answers(["a bowl of rice"]));
      })
    );

    it.effect("logs with no network, starts again, and it lands once", () =>
      Effect.gen(function* () {
        yield* setClock;
        // One launch, which closes with its scope, then another.
        yield* Effect.gen(function* () {
          const person = yield* using;
          yield* person.finds(labelled(said("home.tabs.addMeal")));
          person.home.network.up = false;
          yield* logsFeta(person);
        }).pipe(Effect.scoped);
        yield* titlesOf(sam).pipe(answers([]));

        const { device, finds, home, play } = yield* using;
        yield* finds(Locator.text("Feta"));
        yield* finds(
          Locator.text(saidWith("home.today.pending.title")({ count: 1 }))
        );
        yield* titlesOf(sam).pipe(answers([]));

        home.network.up = true;
        // They open the app again, which is when it looks for a network.
        device.setAppState("background");
        yield* TestHost.settle;
        device.setAppState("active");
        yield* TestHost.settle;
        yield* eventually(titlesOf(sam), ["Feta"]);
        yield* play.expect(Locator.text("Feta")).toHaveCount(1);
      })
    );

    it.effect("leaves the phone to someone else, who finds nothing of it", () =>
      Effect.gen(function* () {
        yield* setClock;
        const person = yield* using;
        const { answers: answer, finds, play, presses, sees } = person;
        yield* Day.use((days) => days.send(logged({ mealId: "m-1" }))).pipe(
          Effect.provideService(CurrentPerson, { personId: sam })
        );
        yield* finds(Locator.text("Rice"));
        yield* presses(
          `${said("home.settings.signOut.label")}, sam@example.test`
        );
        yield* answer("home.settings.signOut.label");
        yield* sees("account.welcome.title");

        yield* signUp(person);
        yield* play.expect(Locator.text("Rice")).toBeAbsent();
        yield* logsFeta(person);
        yield* eventually(titlesOf(ada), ["Feta"]);
        yield* titlesOf(sam).pipe(answers(["Rice"]));

        const store = yield* KeyValueStore.KeyValueStore;
        const keys = yield* store.keys;
        expect(Arr.filter(keys, Str.includes(".sam."))).toStrictEqual([]);
        expect(Arr.some(keys, Str.includes(".ada."))).toBe(true);
      })
    );
  });
}
