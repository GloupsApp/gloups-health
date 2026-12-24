import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { Locator, TestHost } from "effect/ui/testing";
import { afterEach, vi } from "vitest";

import type { Surroundings } from "../../src/ambient/components/Ambient.ts";
import { AboveKeyboard } from "../../src/kit/AboveKeyboard.ts";
import { BottomSheet } from "../../src/kit/BottomSheet.ts";
import { Glass } from "../../src/kit/Glass.ts";
import { Scroll } from "../../src/kit/Scroll.ts";
import { Sheet } from "../../src/kit/Sheet.ts";
import { bench, benchIn, labelled, phone, say, withProp } from "./bench.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

const surface = (around: Partial<Surroundings>) => {
  vi.stubGlobal("expo", {
    modules: { ExpoGlassEffect: { isGlassEffectAPIAvailable: true } },
  });

  return Effect.map(
    benchIn(around)((h) => Glass(h).prop("testID", "glass")),
    ({ play }) => play.root.get(Locator.testId("glass"))
  );
};

layer(phone, { buildPerTest: true })("glass", (it) => {
  it.effect("turns opaque for whoever asked for less transparency", () =>
    Effect.gen(function* () {
      const clear = yield* surface({});
      const opaque = yield* surface({ reduceTransparency: true });

      expect(clear.tag).toBe("expo:ExpoGlassEffect_GlassView");
      expect(opaque).toMatchObject({
        props: { backgroundColor: "#fffdfa", borderWidth: 0.5 },
        tag: "view",
      });
    })
  );
});

const top = (around: Partial<Surroundings>, sheet: boolean) =>
  Effect.map(
    benchIn(around)((h) => Scroll(h, { sheet })),
    (drawn) => {
      const props = drawn.props(Locator.tag("scroll"));
      const content = props["contentContainerStyle"] as {
        readonly paddingTop: number;
      };

      return [props["contentInsetAdjustmentBehavior"], content.paddingTop];
    }
  );

layer(phone, { buildPerTest: true })("a page", (it) => {
  it.effect("starts below the clock, which Android leaves to the app", () =>
    Effect.gen(function* () {
      const ios = yield* top({}, false);
      const android = yield* top({ os: "android" }, false);
      const sheet = yield* top({ os: "android" }, true);

      expect([ios, android, sheet]).toStrictEqual([
        ["automatic", 0],
        ["automatic", 47],
        ["never", 0],
      ]);
    })
  );
});

layer(phone, { buildPerTest: true })("a sheet", (it) => {
  it.effect("closes with its cross, or with its OK once it saves", () =>
    Effect.gen(function* () {
      const asks = yield* bench((h) =>
        Sheet(h, { children: h.view, onClose: say("closed"), title: "Week" })
      );
      const saves = yield* benchIn({ language: "fr" })((h) =>
        Sheet(h, { children: h.view, done: true, onClose: say("ok") })
      );

      yield* asks.press("Close");
      yield* saves.press("OK");

      expect([asks.said(), saves.said()]).toStrictEqual([["closed"], ["ok"]]);
      yield* saves.play.expect(labelled("Fermer")).toBeAbsent();
    })
  );

  it.effect("floats, and closes from everywhere it should", () =>
    Effect.gen(function* () {
      const drawn = yield* bench((h) =>
        BottomSheet(h, {
          children: h.view,
          onClose: say("closed"),
          title: "Lunch",
        })
      );
      const modal = Locator.tag("modal");

      yield* drawn.press("OK");
      yield* drawn.play.fire(modal, "requestClose", {});
      yield* drawn.play.fire(
        withProp("importantForAccessibility")("no"),
        "press",
        { x: 0, y: 0 }
      );

      expect(drawn.said()).toStrictEqual(["closed", "closed", "closed"]);
      yield* drawn.play.expect(Locator.text("Lunch")).toExist();
    })
  );

  it.effect("dims the page all around it, its round corners included", () =>
    Effect.gen(function* () {
      const { props } = yield* bench((h) =>
        BottomSheet(h, { children: h.view, onClose: say("closed") })
      );

      expect(props(withProp("importantForAccessibility")("no"))).toMatchObject({
        bottom: 0,
        left: 0,
        position: "absolute",
        right: 0,
        top: 0,
      });
    })
  );
});

const raised = withProp("paddingBottom")(300);
/** The keyboard comes over what fills the screen. */
const typing = Effect.gen(function* () {
  const device = yield* TestDevice.TestDevice;
  const { height, width } = { height: 844, width: 390 };
  device.setMeasure(() => ({ height, width, x: 0, y: 0 }));
  yield* TestHost.settle;
  device.showKeyboard(300);
  yield* TestHost.settle;
});

layer(phone, { buildPerTest: true })("over the keyboard", (it) => {
  it.effect("stands a sheet from the bottom", () =>
    Effect.gen(function* () {
      const { play } = yield* bench((h) =>
        BottomSheet(h, { children: h.view, onClose: say("closed") })
      );
      yield* play.expect(raised).toBeAbsent();
      yield* typing;
      yield* play.expect(raised).toExist();
    })
  );

  for (const [os, lifts] of [
    // Its scroll views make the room themselves.
    ["ios", 0],
    ["android", 1],
  ] as const) {
    it.effect(`ends a page that scrolls, on ${os}`, () =>
      Effect.gen(function* () {
        const { play } = yield* benchIn({ os })((h) =>
          AboveKeyboard(h, h.view)
        );
        yield* typing;
        yield* play.expect(raised).toHaveCount(lifts);
      })
    );
  }
});
