import { expect, layer as suite } from "@effect/vitest";
import { Day } from "@gloups/domain/Day/Day.aggregate";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { Cooking } from "@gloups/domain/Kitchen/Cooking.aggregate";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import { Locator } from "effect/ui/testing";

import { BatchPage } from "../../src/pages/batch/index.ts";
import { AppRoute } from "../../src/routes.ts";
import { labelled } from "../kit/bench.ts";
import { sam } from "../sync/journal.ts";
import {
  askForBatch,
  chicken,
  chili,
  Cook,
  curry,
  dishes,
  done,
  part,
} from "./kitchen.ts";
import { alerts, answer, holds, layer, makeKitchen, shows } from "./phone.ts";

const opened = (kitchen: Effect.Success<typeof makeKitchen>) =>
  Effect.gen(function* () {
    const drawn = yield* kitchen.open((h) => BatchPage(h, {}));
    yield* shows(drawn, Locator.text("Batch cooking"));

    return { ...kitchen, ...drawn, drawn };
  });

const page = Effect.flatMap(makeKitchen, opened);

/** The page over a session already written. */
const read = Effect.gen(function* () {
  yield* askForBatch;
  yield* Cook.use(({ says }) => says(done(dishes)));
  const shown = yield* page;
  yield* shows(shown.drawn, labelled("Show details for Chili"));

  return shown;
});

const plansOn = (date: string) =>
  Effect.map(
    Day.use((days) => days.get(dayOf(sam, date))),
    ({ plans }) => Arr.map(plans, ({ title }) => title)
  );

suite(layer, { buildPerTest: true })("the batch page", (it) => {
  it.effect("shows the dishes as they are written, then the session", () =>
    Effect.gen(function* () {
      yield* askForBatch;
      const { drawn, play, press } = yield* page;
      const cook = yield* Cook;
      yield* shows(drawn, Locator.text("0 of 2 dishes"));
      yield* cook.says(part(chili));
      yield* shows(drawn, Locator.text("Chili"));
      yield* play.expect(Locator.text("1 of 2 dishes")).toExist();
      yield* play.expect(labelled("Being prepared")).toHaveCount(1);

      yield* cook.says(part(chicken));
      yield* shows(drawn, labelled("The session plan, being prepared"));
      yield* cook.says(done(dishes));

      // The chicken does not freeze, so the box of the fourth day is not made.
      yield* shows(
        drawn,
        Locator.text("8 boxes in 1\u00A0h\u00A030\u00A0min, Tuesday 22")
      );
      for (const text of [
        "Tue to Wed",
        "Sun, take out the day before",
        "In the fridge 3 days, the rest in the freezer. 1 meal stays open.",
      ]) {
        yield* play.expect(Locator.text(text)).toExist();
      }
      yield* play
        .expect(labelled("Sunday 27: Dinner, Roast chicken"))
        .toBeAbsent();
      yield* play
        .expect(labelled("Sunday 27: Lunch, Chili, freezer"))
        .toExist();

      yield* press("Show details for Roast chicken");
      yield* play.expect(labelled("Carbs, 60 grams")).toExist();
      yield* play.expect(Locator.text("Chicken, 300 g")).toExist();
      yield* play
        .expect(Locator.text("Onions, 3 (for several dishes)"))
        .toExist();
      yield* play
        .expect(Locator.text("3 min in the microwave. Add the parsley"))
        .toExist();
      yield* press("Hide details for Roast chicken");
      yield* play.expect(Locator.text("Chicken, 300 g")).toBeAbsent();
    })
  );

  it.effect("finds the session written while nobody looked", () =>
    Effect.gen(function* () {
      yield* askForBatch;
      const kitchen = yield* makeKitchen;
      yield* Effect.scoped(
        Effect.gen(function* () {
          const { drawn } = yield* opened(kitchen);
          yield* shows(drawn, Locator.text("0 of 2 dishes"));
        })
      );
      yield* Cook.use(({ says }) => says(part(chili), done(dishes)));

      const { drawn, play } = yield* opened(kitchen);
      yield* shows(drawn, labelled("Show details for Chili"));
      yield* play.expect(labelled("Plan the boxes and groceries")).toExist();
    })
  );

  it.effect("swaps one dish and keeps the others", () =>
    Effect.gen(function* () {
      const { drawn, play, press } = yield* read;
      yield* press("Show details for Chili");
      yield* press("Swap Chili");
      yield* shows(drawn, Locator.text("0 of 1 dishes"));
      yield* Cook.use(({ says }) => says(done(curry)));

      yield* shows(drawn, labelled("Show details for Chickpea curry"));
      yield* play.expect(labelled("Show details for Roast chicken")).toExist();
      yield* play.expect(Locator.text("Chili")).toBeAbsent();
    })
  );

  it.effect("keeps the session when a swap comes to nothing", () =>
    Effect.gen(function* () {
      const { drawn, network, play, press } = yield* read;
      yield* press("Show details for Chili");
      yield* press("Swap Chili");
      yield* Cook.use(({ says }) => says({ _tag: "Broke" }));
      yield* shows(drawn, Locator.text(/^Your session couldn't be put/u));
      yield* play.expect(labelled("Hide details for Chili")).toExist();

      network.up = false;
      yield* press("Swap Chili");
      yield* shows(drawn, Locator.text(/^Your session couldn't be put/u));
      yield* play.expect(labelled("Hide details for Chili")).toExist();
    })
  );

  it.effect("plans the boxes, then opens the session", () =>
    Effect.gen(function* () {
      const { drawn, press, went } = yield* read;
      yield* press("Plan the boxes and groceries");
      yield* holds(() => {
        expect(went).toStrictEqual([["replaced", AppRoute.BatchSession()]]);
      });
      expect(
        drawn.props(labelled("Plan the boxes and groceries"))
      ).toMatchObject({ accessibilityState: { busy: true } });
      yield* plansOn("2026-12-23").pipe(
        Effect.map((titles) => expect(titles).toStrictEqual(["Chili"]))
      );
    })
  );

  it.effect("goes to the session though its shopping never shows", () =>
    Effect.gen(function* () {
      const { network, press, went } = yield* read;
      yield* press("Plan the boxes and groceries");
      network.up = false;
      yield* TestClock.adjust("5 seconds");
      yield* holds(() => {
        expect(went.at(-1)).toStrictEqual([
          "replaced",
          AppRoute.BatchSession(),
        ]);
      });
    })
  );

  it.effect(
    "says it when nobody answers, and starts over once somebody does",
    () =>
      Effect.gen(function* () {
        const { drawn, network, press, went } = yield* read;
        network.up = false;
        yield* press("Plan the boxes and groceries");
        const said = yield* alerts;
        expect(said).toStrictEqual([
          "The server didn't answer. Try again in a moment.",
        ]);
        yield* answer("OK");

        network.up = true;
        yield* shows(drawn, labelled("Start over with other choices"));
        yield* press("Start over with other choices");
        yield* holds(() => {
          expect(went).toStrictEqual([["replaced", AppRoute.Week()]]);
        });
        const { draft } = yield* Cooking.use((all) => all.get(sam));
        expect(draft).toBeNull();
      })
  );

  it.effect("asks for another session with the same choices", () =>
    Effect.gen(function* () {
      const { drawn, press } = yield* read;
      yield* press("Another suggestion");
      yield* shows(drawn, Locator.text("0 of 2 dishes"));
      yield* Cook.use(({ says }) =>
        says(
          done({ ...dishes, recipes: [{ ...chili, title: "Dal" }, chicken] })
        )
      );
      yield* shows(drawn, labelled("Show details for Dal"));
    })
  );

  it.effect("offers another try, or the choices when there is none", () =>
    Effect.gen(function* () {
      const kitchen = yield* makeKitchen;
      const { drawn, press, went } = yield* opened(kitchen);
      yield* shows(drawn, labelled("Choose my week"));
      yield* press("Choose my week");
      yield* press("Close");
      expect(went).toStrictEqual([["replaced", AppRoute.Week()], "back"]);

      yield* askForBatch;
      yield* shows(drawn, Locator.text("0 of 2 dishes"));
      yield* Cook.use(({ says }) => says({ _tag: "Broke" }));
      yield* shows(drawn, labelled("Try again"));
      yield* press("Try again");
      yield* shows(drawn, Locator.text("0 of 2 dishes"));
    })
  );
});
