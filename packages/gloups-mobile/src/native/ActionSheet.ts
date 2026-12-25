import * as Native from "@effect/ui-native/Native";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";

interface ActionSheetManager {
  readonly showActionSheetWithOptions: (
    options: {
      readonly options: readonly string[];
      readonly cancelButtonIndex: number;
      readonly destructiveButtonIndices: readonly number[];
    },
    onPicked: (index: number) => void
  ) => void;
}

export interface Action {
  readonly id: string;
  readonly label: string;
  /** Takes something away: iOS shows it in red. */
  readonly destructive?: boolean | undefined;
}

/**
 * The menu iOS slides up from the bottom, with its way out set apart. Answers
 * the `id` picked, or null when it was closed without one. Android has no such
 * menu: it answers null at once, so draw one there.
 */
export const showActionSheet = ({
  actions,
  cancel,
}: {
  readonly actions: readonly Action[];
  readonly cancel: string;
}): Effect.Effect<string | null> =>
  Native.Device.use((device) =>
    Effect.callback<string | null>((resume) => {
      const manager: ActionSheetManager | undefined =
        device.module("ActionSheetManager") ?? undefined;

      if (manager === undefined) {
        resume(Effect.succeed(null));

        return;
      }

      manager.showActionSheetWithOptions(
        {
          cancelButtonIndex: actions.length,
          destructiveButtonIndices: Arr.flatMap(actions, (action, index) =>
            action.destructive === true ? [index] : []
          ),
          options: [...Arr.map(actions, ({ label }) => label), cancel],
        },
        (index) => {
          resume(Effect.succeed(actions[index]?.id ?? null));
        }
      );
    })
  );
