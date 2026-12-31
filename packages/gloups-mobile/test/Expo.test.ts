import * as Native from "@effect/ui-native/Native";
import * as NativeHost from "@effect/ui-native/NativeHost";
import type { NativeNode } from "@effect/ui-native/NativeHost";
import { afterEach, expect, it, vi } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Renderer from "effect/ui/Renderer";
import * as UiSchema from "effect/ui/UiSchema";

import { call, callView, expoModule, expoView } from "../src/native/Expo.ts";

const install = (modules: Record<string, unknown>, app?: string) => {
  vi.stubGlobal("expo", { modules, __expo_app_identifier__: app });
};

const Lenses = Native.component({
  name: "Lenses",
  model: Schema.Null,
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => null,
  update: {},
  view: (h) => h.view.children(expoView("Lens")(h), expoView("Lens_Wide")(h)),
});

/** The names native is asked for when `Lenses` renders on a phone. */
const namesAsked = Effect.gen(function* () {
  const names: string[] = [];
  const committed = yield* Deferred.make<void>();

  const native = NativeHost.make({
    // What a first render calls of React Native's renderer.
    ui: {
      appendChild: (parent) => parent,
      appendChildToSet: () => {},
      completeRoot: () => {},
      createChildSet: () => ({}),
      createNode: (_tag, name) => {
        names.push(name);

        return {};
      },
      registerEventHandler: () => {},
    } as Partial<NativeHost.UIManager> as NativeHost.UIManager,
    device: Native.Device.defaultValue(),
    rootTag: 1,
    onCommit: () => {
      Deferred.doneUnsafe(committed, Effect.void);
    },
  });

  yield* Renderer.mount(Lenses, {}, native.root).pipe(
    Effect.provideContext(
      Context.make(Renderer.Renderer, { host: native.host }).pipe(
        Context.add(Native.Host, native.operations)
      )
    )
  );
  yield* Deferred.await(committed);

  return names;
});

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

it.effect("asks native for a view by the name Expo registers it under", () =>
  Effect.gen(function* () {
    install({});

    const alone = yield* namesAsked;

    // An app that hosts several Expo runtimes, named after this file loaded.
    install({}, "gloups");

    const hosted = yield* namesAsked;

    expect(alone).toStrictEqual([
      "RCTView",
      "ViewManagerAdapter_Lens",
      "ViewManagerAdapter_Lens_Wide",
    ]);

    expect(hosted).toStrictEqual([
      "RCTView",
      "ViewManagerAdapter_Lens_gloups",
      "ViewManagerAdapter_Lens_Wide_gloups",
    ]);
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
