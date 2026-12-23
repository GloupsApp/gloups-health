import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";

import { expo, uuid } from "./Module.ts";

export class KeepAwake extends Context.Service<
  KeepAwake,
  {
    /** The screen stays on until the scope closes. Never fails. */
    readonly hold: Effect.Effect<void, never, Scope.Scope>;
  }
>()("@gloups/mobile/native/services/KeepAwake") {}

interface ExpoKeepAwake {
  readonly activate: (tag: string) => Promise<unknown>;
  readonly deactivate: (tag: string) => Promise<unknown>;
}

const keepAwake = expo<ExpoKeepAwake>("ExpoKeepAwake");

export const layer = Layer.succeed(
  KeepAwake,
  KeepAwake.of({
    // One tag for each holder, so the first to leave does not dim the others.
    hold: Effect.acquireRelease(
      Effect.tap(uuid, (tag) =>
        keepAwake("activate", (native) => native.activate(tag))
      ),
      (tag) =>
        Effect.ignore(
          keepAwake("deactivate", (native) => native.deactivate(tag))
        )
    ).pipe(Effect.ignore),
  })
);

/** Counts who holds the screen on in `held`, for a test. */
export const layerTest = (held = { count: 0 }): Layer.Layer<KeepAwake> =>
  Layer.succeed(
    KeepAwake,
    KeepAwake.of({
      hold: Effect.acquireRelease(
        Effect.sync(() => void (held.count += 1)),
        () => Effect.sync(() => void (held.count -= 1))
      ),
    })
  );
