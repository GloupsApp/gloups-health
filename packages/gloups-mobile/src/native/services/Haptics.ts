import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { expo } from "./Module.ts";

/** What a hand can feel: a press, a step along a scale, or how something ended. */
export type Haptic = "press" | "step" | "success" | "warning" | "error";

export class Haptics extends Context.Service<
  Haptics,
  {
    /** Never fails: a phone that stays still is no reason to stop. */
    readonly play: (haptic: Haptic) => Effect.Effect<void>;
  }
>()("@gloups/mobile/native/services/Haptics") {}

interface ExpoHaptics {
  readonly impactAsync: (style: "light") => Promise<void>;
  readonly selectionAsync: () => Promise<void>;
  readonly notificationAsync: (
    type: "success" | "warning" | "error"
  ) => Promise<void>;
}

const haptics = expo<ExpoHaptics>("ExpoHaptics");

export const layer = Layer.succeed(
  Haptics,
  Haptics.of({
    play: (haptic) =>
      Effect.ignore(
        haptics(haptic, (native) => {
          switch (haptic) {
            case "press":
              return native.impactAsync("light");
            case "step":
              return native.selectionAsync();
            default:
              return native.notificationAsync(haptic);
          }
        })
      ),
  })
);

/** Writes what it would have played to `played`, for a test. */
export const layerTest = (played: Haptic[] = []): Layer.Layer<Haptics> =>
  Layer.succeed(
    Haptics,
    Haptics.of({
      play: (haptic) => Effect.sync(() => void played.push(haptic)),
    })
  );
