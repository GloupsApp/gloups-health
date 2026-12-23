import * as Css from "@effect/ui-native/kit/Css";
import type * as Native from "@effect/ui-native/Native";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { expo } from "./Module.ts";

export class SystemBackground extends Context.Service<
  SystemBackground,
  {
    /**
     * Colours the window behind every screen, which shows for a moment as one
     * replaces another. Never fails.
     */
    readonly set: (color: Native.Color) => Effect.Effect<void>;
  }
>()("@gloups/mobile/native/services/SystemBackground") {}

interface ExpoSystemUI {
  readonly setBackgroundColorAsync: (
    color: Native.ProcessedColor
  ) => Promise<void>;
}

const systemUi = expo<ExpoSystemUI>("ExpoSystemUI");

export const layer = Layer.succeed(
  SystemBackground,
  SystemBackground.of({
    set: (color) =>
      Option.match(Css.color(color), {
        onNone: () => Effect.void,
        onSome: (processed) =>
          Effect.ignore(
            systemUi("set", (native) =>
              native.setBackgroundColorAsync(processed)
            )
          ),
      }),
  })
);

/** Writes each colour to `colors`, for a test. */
export const layerTest = (
  colors: Native.Color[] = []
): Layer.Layer<SystemBackground> =>
  Layer.succeed(
    SystemBackground,
    SystemBackground.of({
      set: (color) => Effect.sync(() => void colors.push(color)),
    })
  );
