// How far the clock, the camera and the home indicator reach into the screen.
import * as Native from "@effect/ui-native/Native";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { nativeView } from "./view.ts";

export const Insets = Schema.Struct({
  bottom: Schema.Finite,
  left: Schema.Finite,
  right: Schema.Finite,
  top: Schema.Finite,
});
export type Insets = typeof Insets.Type;

const none: Insets = { bottom: 0, left: 0, right: 0, top: 0 };

interface SafeAreaModule {
  readonly getConstants: () => {
    readonly initialWindowMetrics?: { readonly insets: Insets } | null;
  };
}

/** The insets at launch, so the first screen is drawn in place. */
export const initial: Effect.Effect<Insets> = Native.Device.useSync(
  (device) => {
    const module: SafeAreaModule | undefined =
      device.module("RNCSafeAreaContext");

    return module?.getConstants().initialWindowMetrics?.insets ?? none;
  }
);

const provider = nativeView<{
  readonly insetsChange: { readonly insets: Insets };
}>()("safeAreaProvider", {
  viewName: "RNCSafeAreaProvider",
  defaults: { flex: 1 },
});

/** Holds the app, and tells its insets once shown and at each change. */
export const SafeAreaProvider = <Msg>(
  h: Native.H<Msg>,
  onInsets: (insets: Insets) => Msg
) => provider(h).on("insetsChange", ({ insets }) => onInsets(insets));
