import type { NativeNode } from "@effect/ui-native/NativeHost";
import { afterEach, expect, it, vi } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { call, callView, expoModule } from "../src/native/Expo.ts";

const install = (modules: Record<string, unknown>) => {
  vi.stubGlobal("expo", { modules });
};

afterEach(() => {
  vi.unstubAllGlobals();
});

it.effect("fails with the module's name when the build has none", () =>
  Effect.gen(function* () {
    install({});

    const error = yield* Effect.flip(expoModule<object>("ExpoHaptics"));

    expect(error).toMatchObject({ _tag: "DeviceError", module: "ExpoHaptics" });
  })
);

it.effect("answers with a value or a promise's value", () =>
  Effect.gen(function* () {
    install({ Clock: { later: () => Promise.resolve(2), now: () => 1 } });

    type Clock = { later: () => Promise<number>; now: () => number };

    const now = yield* call("Clock", "now", (clock: Clock) => clock.now());
    const later = yield* call("Clock", "later", (clock: Clock) =>
      clock.later()
    );

    expect([now, later]).toStrictEqual([1, 2]);
  })
);

it.effect("names the call native refused, and keeps its reason", () =>
  Effect.gen(function* () {
    const refusal = new Error("refused");
    install({ Clock: { later: () => Promise.reject(refusal) } });

    const error = yield* Effect.flip(
      call("Clock", "later", (clock: { later: () => Promise<number> }) =>
        clock.later()
      )
    );

    expect(error).toMatchObject({
      cause: refusal,
      method: "later",
      module: "Clock",
    });
  })
);

it.effect("calls a view's method on the view it is given", () =>
  Effect.gen(function* () {
    const node = { tag: 42 } as NativeNode;

    install({
      Lens: {
        ViewPrototypes: {
          Lens_Wide: {
            zoom(this: { nativeTag: number }, by: number) {
              return Promise.resolve([this.nativeTag, by]);
            },
          },
        },
      },
    });

    const zoomed = yield* callView<number[]>("Lens_Wide", "zoom", node, 3);

    expect(zoomed).toStrictEqual([42, 3]);
  })
);

it.effect("refuses a method the view does not have", () =>
  Effect.gen(function* () {
    install({ Lens: { ViewPrototypes: { Lens: {} } } });

    const error = yield* Effect.flip(
      callView<void>("Lens", "zoom", { tag: 1 } as NativeNode)
    );

    expect(error).toMatchObject({ method: "zoom", module: "Lens" });
  })
);
