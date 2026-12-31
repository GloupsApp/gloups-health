import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { Locator } from "effect/ui/testing";
import { afterEach, vi } from "vitest";

import { Button } from "../../src/kit/Button.ts";
import { Segmented } from "../../src/kit/Segmented.ts";
import { Tap } from "../../src/kit/Tap.ts";
import { bench, labelled, phone, say } from "./bench.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

layer(phone, { buildPerTest: true })("a tap", (it) => {
  it.effect("reaches its handler, without a buzz by default", () =>
    Effect.gen(function* () {
      const impactAsync = vi.fn(() => Promise.resolve());
      vi.stubGlobal("expo", { modules: { ExpoHaptics: { impactAsync } } });

      const drawn = yield* bench((h) => [
        Tap(h, { id: "quiet", onPress: say("quiet") }).prop(
          "accessibilityLabel",
          "Quiet"
        ),
        Tap(h, { haptic: true, id: "felt", onPress: say("felt") }).prop(
          "accessibilityLabel",
          "Felt"
        ),
      ]);

      yield* drawn.press("Quiet");
      const before = impactAsync.mock.calls.length;
      yield* drawn.press("Felt");

      expect(before).toBe(0);
      expect(impactAsync).toHaveBeenCalledExactlyOnceWith("light");
      expect(drawn.said()).toStrictEqual(["quiet", "felt"]);
    })
  );

  it.effect("is one button for a screen reader", () =>
    Effect.gen(function* () {
      const drawn = yield* bench((h) =>
        Tap(h, { id: "a", onPress: say("a") }).prop("accessibilityLabel", "A")
      );

      expect(drawn.props(labelled("A"))).toMatchObject({
        accessible: true,
        role: "button",
      });
    })
  );

  it.effect("fades while disabled, unless it is only inert", () =>
    Effect.gen(function* () {
      const drawn = yield* bench((h) => [
        Tap(h, { disabled: true, id: "a", onPress: say("a") }).prop(
          "accessibilityLabel",
          "Faded"
        ),
        Tap(h, { dim: false, disabled: true, id: "b", onPress: say("b") }).prop(
          "accessibilityLabel",
          "Plain"
        ),
      ]);

      expect([
        drawn.props(labelled("Faded"))["opacity"],
        drawn.props(labelled("Plain"))["opacity"],
      ]).toStrictEqual([0.4, 1]);
    })
  );
});

layer(phone, { buildPerTest: true })("a button", (it) => {
  it.effect("refuses a press while it loads, and says it is busy", () =>
    Effect.gen(function* () {
      const drawn = yield* bench((h) =>
        Button(h, { id: "save", label: "Save", loading: true, onPress: say(1) })
      );

      expect(drawn.props(labelled("Save"))).toMatchObject({
        accessibilityState: { busy: true, disabled: true },
        opacity: 1,
      });
      yield* drawn.play.expect(Locator.tag("activityIndicator")).toExist();
    })
  );
});

layer(phone, { buildPerTest: true })("a segmented control", (it) => {
  it.effect("says which segment is on, and gives back the one pressed", () =>
    Effect.gen(function* () {
      const drawn = yield* bench((h) =>
        Segmented(h, {
          id: "size",
          onPick: say,
          options: [
            { label: "Whole", value: 1 },
            { label: "None", value: null },
          ],
          value: 1,
        })
      );

      yield* drawn.press("None");

      expect(drawn.props(labelled("Whole"))).toMatchObject({
        accessibilityState: { checked: true, selected: true },
        role: "radio",
      });
      expect(drawn.said()).toStrictEqual([null]);
    })
  );
});
