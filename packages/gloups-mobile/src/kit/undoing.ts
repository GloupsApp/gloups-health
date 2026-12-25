import * as Alert from "@effect/ui-native/kit/Alert";
import * as Native from "@effect/ui-native/Native";
import * as Effect from "effect/Effect";

/**
 * Makes the way back a toast offers. The toast is gone when it runs, and often
 * the page too, so it says so itself when it fails: the person would believe
 * it was undone.
 */
export const undoing = Effect.map(
  Native.Device,
  (device) =>
    <E>({
      failed,
      run,
    }: {
      readonly run: Effect.Effect<void, E>;
      readonly failed: string;
    }): Effect.Effect<void> =>
      run.pipe(
        Effect.catch(() => Alert.alert({ title: failed })),
        Effect.ignore,
        Effect.provideService(Native.Device, device)
      )
);
