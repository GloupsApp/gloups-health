import * as Native from "@effect/ui-native/Native";
import { TestDevice } from "@effect/ui-native/testing";
import { layer } from "@effect/vitest";
import { CurrentPerson } from "@gloups/domain/CurrentPerson.context";
import { Day } from "@gloups/domain/Day/Day.aggregate";
import { Favorites } from "@gloups/domain/Kitchen/Favorites.aggregate";
import { PinFavorite } from "@gloups/domain/Kitchen/PinFavorite.command";
import * as Effect from "effect/Effect";
import { Locator, TestHost } from "effect/ui/testing";
import { vi } from "vitest";

import { type Home, newHome, phone, sam, samsHome } from "../app-on-phone.ts";
import { labelled, withProp } from "../kit/bench.ts";
import { said, saidWith, using } from "../session/person.ts";
import { accepted } from "../session/server.ts";
import { date, logged, rice, setClock } from "../sync/journal.ts";

/*
 * Each page with a field, in the whole app, once the keyboard is up. What was
 * typed has to stay above it, and room for it is made once: twice would leave
 * a band of nothing.
 */

type Using = Effect.Success<typeof using>;
type Press = ReturnType<Using["press"]>;
type Step = Effect.Effect<unknown, Effect.Error<Press>, Effect.Services<Press>>;

interface Page {
  readonly name: string;
  readonly goes: (person: Using) => Step;
  /** On iOS, how many views end above the keyboard, and how many scroll views make the room. */
  readonly ios: { readonly raised: number; readonly scrolls: number };
}

const KEYBOARD = 300;
const screen = { height: 844, width: 390 };
const insets = { bottom: 34, left: 0, right: 0, top: 47 };

const raised = withProp("paddingBottom")(KEYBOARD);
const scrolls = withProp("automaticallyAdjustKeyboardInsets")(true);

/** Pages that only scroll. */
const scrolling = { raised: 0, scrolls: 1 };
/** Sheets with a button under their fields. */
const sheet = { raised: 1, scrolls: 0 };

const link = (path: string, key: string, ios: Page["ios"]): Page => ({
  goes: ({ open, sees }) => Effect.andThen(open(path), sees(key)),
  ios,
  name: path,
});

const signIn = ({ press }: Using) => press("account.welcome.start");

const newcomers: readonly Page[] = [
  { goes: signIn, ios: scrolling, name: "signing in" },
  {
    goes: (person) =>
      signIn(person).pipe(
        Effect.andThen(
          person.types("account.signIn.email", "ada@example.test")
        ),
        Effect.andThen(person.types("account.signIn.password", "synthetic-1")),
        Effect.andThen(person.press("account.signIn.submit.signUp")),
        Effect.andThen(person.press("account.consent.accept")),
        Effect.andThen(person.sees("account.onboarding.who.title"))
      ),
    ios: scrolling,
    name: "saying who they are",
  },
];

const meal = ({ finds, open }: Using) =>
  Effect.andThen(
    open(`meal/m-1?date=${date}`),
    finds(labelled(said("logging.mealResult.addFood")))
  );

/** Picks the correction in the menu: the system's own on iOS, a sheet elsewhere. */
const correct = (person: Using) =>
  Effect.gen(function* () {
    const native = yield* Native.Device;
    const words = said("logging.mealResult.correct");
    const { module } = native;
    vi.spyOn(native, "module").mockImplementation((name) =>
      name === "ActionSheetManager"
        ? {
            showActionSheetWithOptions: (
              { options }: { readonly options: readonly string[] },
              onPicked: (index: number) => void
            ) => {
              onPicked(options.indexOf(words));
            },
          }
        : module(name)
    );
    yield* person.press("logging.meal.more");

    if (native.os === "android") {
      yield* person.play.fire(Locator.text(words), "press", { x: 0, y: 0 });
    }

    yield* person.sees("logging.correctionSheet.title");
  });

const pages: readonly Page[] = [
  link("products", "logging.products.title", scrolling),
  link("settings/profile", "account.profile.title", scrolling),
  link("settings/kitchen", "account.kitchen.title", scrolling),
  link("log", "logging.log.title", sheet),
  { goes: meal, ios: scrolling, name: "a meal" },
  {
    goes: (person) => Effect.andThen(meal(person), correct(person)),
    ios: sheet,
    name: "a meal to correct in a sentence",
  },
  {
    goes: (person) =>
      Effect.andThen(meal(person), person.press("logging.mealResult.addFood")),
    // The meal is still under it.
    ios: { raised: 1, scrolls: 1 },
    name: "a food to add to a meal",
  },
  {
    goes: ({ finds, open, play }) => {
      const row = labelled(
        saidWith("account.favorites.rowShow")({ kcal: 130, title: "Rice" })
      );

      return open("settings/favorites").pipe(
        Effect.andThen(finds(row)),
        Effect.andThen(
          play.fire(row, "accessibilityAction", { actionName: "edit" })
        )
      );
    },
    ios: sheet,
    name: "a favourite to change",
  },
];

/** Someone new, on a phone with nothing on it. */
const nobody = (): Home => {
  const home = newHome();
  home.signIn.answer = () => accepted();

  return home;
};

/** Sam ate rice, and pinned it. */
const ate = Effect.gen(function* () {
  const days = yield* Day;
  yield* days.send(logged({ mealId: "m-1" }));
  const favorites = yield* Favorites;
  yield* favorites.send(
    PinFavorite.make({
      favorite: {
        id: "f-1",
        items: [{ hidden: false, name: rice.name, portion: rice.portion }],
        kind: "food",
        sourceItemId: null,
        sourceMealId: "m-1",
        title: "Rice",
      },
      person: sam,
    })
  );
}).pipe(Effect.provideService(CurrentPerson, { personId: sam }));

/** The keyboard comes up over a page that ends at the bottom of the screen. */
const typing = Effect.fnUntraced(function* (
  { device, play }: Using,
  os: "ios" | "android"
) {
  yield* play.fire(Locator.tag("safeAreaProvider"), "insetsChange", { insets });
  // iOS starts a sheet under the clock, and tells it that it starts at 0.
  const top = os === "ios" ? insets.top : 0;
  device.setMeasure(() => ({
    height: screen.height - top,
    width: screen.width,
    x: 0,
    y: 0,
  }));
  yield* TestHost.settle;
  yield* play.expect(raised).toBeAbsent();
  device.showKeyboard(KEYBOARD);
  yield* TestHost.settle;
});

for (const os of ["ios", "android"] as const) {
  for (const { before, home, tested, who } of [
    { before: ate, home: samsHome, tested: pages, who: "sam" },
    { before: Effect.void, home: nobody, tested: newcomers, who: "a newcomer" },
  ]) {
    layer(phone({ home, os }), { buildPerTest: true })(
      `${who} typing, on ${os}`,
      (it) => {
        for (const { goes, ios, name } of tested) {
          it.effect(`${name}: ends above the keyboard`, () =>
            Effect.gen(function* () {
              yield* setClock;
              const device = yield* TestDevice.TestDevice;
              // Nothing here draws the frames of a ring that fills.
              device.setAccessibility("reduceMotion", true);
              yield* before;
              const person = yield* using;
              yield* goes(person);
              yield* typing(person, os);

              const { play } = person;
              yield* os === "ios"
                ? Effect.andThen(
                    play.expect(raised).toHaveCount(ios.raised),
                    play.expect(scrolls).toHaveCount(ios.scrolls)
                  )
                : // Its scroll views make no room.
                  play.expect(raised).toHaveCount(ios.raised + ios.scrolls);
            })
          );
        }
      }
    );
  }
}
