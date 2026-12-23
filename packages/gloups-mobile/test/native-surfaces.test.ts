import * as Native from "@effect/ui-native/Native";
import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { TestHost } from "effect/ui/testing";
import { afterEach, vi } from "vitest";

import { Glass } from "../src/native/Glass.ts";
import * as Insets from "../src/native/Insets.ts";
import { draw, say } from "./native-views/phone.ts";

const insets: Insets.Insets = { bottom: 34, left: 0, right: 0, top: 47 };

const phoneWith = (constants: object): Native.Device => {
  const { blur, color, on, os } = Native.Device.defaultValue();

  return {
    blur,
    color,
    module: () => ({ getConstants: () => constants }),
    on,
    os,
  };
};

const read = (device: Native.Device) =>
  Effect.provideService(Insets.initial, Native.Device, device);

const glass = (available: boolean) =>
  Effect.suspend(() => {
    vi.stubGlobal("expo", {
      modules: { ExpoGlassEffect: { isGlassEffectAPIAvailable: available } },
    });

    return draw("ios", (h) =>
      Glass(h)
        .props({ isInteractive: true, tintColor: "#ff0000" })
        .style({ borderRadius: 20 })
    );
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

layer(TestHost.layer())("a surface", (it) => {
  it.effect("is glass where the phone has it", () =>
    Effect.gen(function* () {
      const phone = yield* glass(true);
      const { props } = phone.first(
        "ViewManagerAdapter_ExpoGlassEffect_GlassView"
      );

      expect(props).toMatchObject({
        borderRadius: 20,
        glassEffectStyle: "regular",
        isInteractive: true,
        tintColor: 0xff_ff_00_00,
      });
    })
  );

  it.effect("is a plain view elsewhere, which has no glass to ask for", () =>
    Effect.gen(function* () {
      const old = yield* glass(false);
      vi.stubGlobal("expo", { modules: {} });
      const android = yield* draw("android", (h) => Glass(h));

      const name = "ViewManagerAdapter_ExpoGlassEffect_GlassView";

      expect([...old.all(name), ...android.all(name)]).toStrictEqual([]);
    })
  );

  it.effect("follows the insets native measures", () =>
    Effect.gen(function* () {
      const phone = yield* draw("ios", (h) => Insets.SafeAreaProvider(h, say));

      yield* phone.fire(phone.first("RNCSafeAreaProvider"), "topInsetsChange", {
        frame: { height: 844, width: 390, x: 0, y: 0 },
        insets,
      });

      expect(phone.said()).toStrictEqual(insets);
    })
  );
});

layer(TestHost.layer())("the insets", (it) => {
  it.effect("starts with the insets of the window", () =>
    Effect.gen(function* () {
      const known = yield* read(
        phoneWith({ initialWindowMetrics: { insets } })
      );
      // Android has none until its first window is laid out.
      const unknown = yield* read(phoneWith({ initialWindowMetrics: null }));
      const none = yield* read(TestDevice.make("ios"));

      const zero = { bottom: 0, left: 0, right: 0, top: 0 };
      expect([known, unknown, none]).toStrictEqual([insets, zero, zero]);
    })
  );
});
