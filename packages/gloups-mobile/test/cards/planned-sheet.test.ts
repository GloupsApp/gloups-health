import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import { planOf } from "@gloups/domain/rules/planned";
import * as Effect from "effect/Effect";
import { Locator, TestHost } from "effect/ui/testing";

import { PlannedSheet } from "../../src/cards/PlannedSheet.ts";
import { bench, labelled, say } from "../kit/bench.ts";
import { phone } from "./phone.ts";

const meal = {
  ...planOf({
    carbG: 61.6,
    description: "Smoky and quick",
    ingredients: [
      { alternative: null, name: "Lentils", quantity: "180 g" },
      { alternative: null, name: "Eggs", quantity: "2" },
    ],
    minutes: 25,
    note: "In the freezer",
    steps: ["Rinse the lentils", "Simmer"],
    title: "Lentil dal",
    totalKcal: 520,
  }),
  mealType: "dinner",
} as const;

const sheet = (
  props: Partial<Parameters<typeof PlannedSheet>[1]["props"]> = {}
) =>
  bench((h) =>
    PlannedSheet(h, {
      onEmit: {
        Ate: () => say("ate"),
        Changed: () => say("changed"),
        Closed: () => say("closed"),
        Removed: () => say("removed"),
        Shopped: () => say("shopped"),
      },
      props: { date: "2026-11-10", meal, ...props },
    })
  );

layer(phone(), { buildPerTest: true })("a planned meal, opened", (it) => {
  it.effect("tells what it is, what it needs and how to cook it", () =>
    Effect.gen(function* () {
      const { play } = yield* sheet();

      for (const text of [
        "Lentil dal",
        "Planned dinner · Tuesday 10",
        "Smoky and quick",
        "520\u00A0cal per serving · 25\u00A0min",
        "In the freezer",
        "~ 180\u00A0g",
        "Lentils",
        "The recipe · 2 steps",
        "Simmer",
      ]) {
        yield* play.expect(Locator.text(text)).toExist();
      }
      yield* play.expect(labelled("Carbs, 62 grams")).toExist();
    })
  );

  it.effect("leaves out what a meal copied from the journal does not say", () =>
    Effect.gen(function* () {
      const { play } = yield* sheet({
        meal: {
          ...planOf({ title: "Soup", totalKcal: 300 }),
          mealType: "lunch",
        },
      });

      yield* play.expect(Locator.text("300\u00A0cal per serving")).toExist();
      yield* play.expect(Locator.text(/What you need|recipe/u)).toBeAbsent();
    })
  );

  it.effect("is eaten once, however often it is pressed", () =>
    Effect.gen(function* () {
      const drawn = yield* sheet();
      const ate = drawn.play.root.get(labelled("I ate it"));
      // The second press comes before the button is drawn as disabled.
      ate.fire("press", { x: 0, y: 0 });
      ate.fire("press", { x: 0, y: 0 });
      yield* TestHost.settle;

      expect(drawn.props(labelled("I ate it"))).toMatchObject({
        accessibilityState: { busy: true, disabled: true },
      });
      expect(drawn.said()).toStrictEqual(["ate"]);
    })
  );

  it.effect("offers a change and the shopping list only when asked to", () =>
    Effect.gen(function* () {
      const plain = yield* sheet();
      yield* plain.play.expect(labelled("Change this meal")).toBeAbsent();
      yield* plain.play.expect(labelled("Add to groceries")).toBeAbsent();

      const drawn = yield* sheet({ changes: true, shops: true });
      yield* drawn.press("Change this meal");
      yield* drawn.press("Add to groceries");
      yield* drawn.press("OK");

      expect(drawn.said()).toStrictEqual(["changed", "shopped", "closed"]);
    })
  );

  it.effect("leaves the plan only once the person confirms", () =>
    Effect.gen(function* () {
      const device = yield* TestDevice.TestDevice;
      const drawn = yield* sheet();
      const answer = (button: string) =>
        Effect.andThen(
          Effect.sync(() => {
            device.answerAlert(button);
          }),
          TestHost.settle
        );

      yield* drawn.press("Remove this planned meal");
      yield* answer("Cancel");
      const kept = drawn.said();
      yield* drawn.press("Remove this planned meal");
      yield* answer("Remove");

      expect([kept, drawn.said()]).toStrictEqual([[], ["removed"]]);
    })
  );
});
