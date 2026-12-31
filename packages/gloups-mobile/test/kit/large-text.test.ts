import { expect, layer } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import { Locator } from "effect/ui/testing";

import { CorrectionSheet } from "../../src/meals/components/CorrectionSheet.ts";
import { Details } from "../../src/profile/components/Details.ts";
import { benchIn, labelled, phone, say } from "./bench.ts";

const correcting = (largeText: boolean) =>
  Effect.map(
    benchIn({ largeText })((h) =>
      CorrectionSheet(h, { props: { initial: "" } })
    ),
    ({ play }) => {
      const labels = Arr.map(
        Locator.elements(play.root.container),
        ({ props }) => props?.["accessibilityLabel"]
      );

      return Arr.map(["Your correction", "No sauce"], (label) =>
        labels.indexOf(label)
      );
    }
  );

layer(phone, { buildPerTest: true })("in large text", (it) => {
  it.effect("the field of a correction is above all but its title", () =>
    Effect.gen(function* () {
      const [field = 0, shortcut = 0] = yield* correcting(true);
      expect(field).toBeLessThan(shortcut);
    })
  );

  it.effect("a correction starts with its shortcuts at the usual size", () =>
    Effect.gen(function* () {
      const [field = 0, shortcut = 0] = yield* correcting(false);
      expect(field).toBeGreaterThan(shortcut);
    })
  );

  it.effect("the rows of the profile say all they hold", () =>
    Effect.gen(function* () {
      const { play, props } = yield* benchIn({ largeText: true })((h) =>
        Details(h, {
          draft: {
            activityLevel: "light",
            birthYear: 1990,
            expecting: false,
            goal: "maintain",
            heightCm: 168,
            rateKgPerWeek: 0,
            sex: "female",
            skippedMoments: [],
            targetWeightKg: null,
            weightKg: 70,
          },
          onChange: say,
          onLinkHealth: say("link"),
          onToggle: say,
          open: null,
          usualMovingKcal: null,
        })
      );
      yield* play
        .expect(labelled("Your meals, Breakfast, Lunch, Dinner"))
        .toExist();
      expect(
        props(Locator.text("Breakfast, Lunch, Dinner"))["numberOfLines"]
      ).toBeUndefined();
    })
  );
});
