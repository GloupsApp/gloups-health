import * as Native from "@effect/ui-native/Native";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { showActionSheet } from "../../src/native/ActionSheet.ts";

const actions = [
  { id: "pin", label: "Keep" },
  { destructive: true, id: "delete", label: "Delete" },
];

/** An iPhone where this button is pressed, and what its menu was given. */
const iPhone = (index: number, asked: unknown[] = []) => ({
  blur: () => undefined,
  color: () => null,
  module: (name: string) =>
    name === "ActionSheetManager"
      ? {
          showActionSheetWithOptions: (
            options: unknown,
            onPicked: (index: number) => void
          ) => {
            asked.push(options);
            onPicked(index);
          },
        }
      : undefined,
  on: () => () => undefined,
  os: "ios",
});

const pressing = (device: Native.Device) =>
  showActionSheet({ actions, cancel: "Cancel" }).pipe(
    Effect.provideService(Native.Device, device)
  );

it.effect(
  "the menu of iOS sets the way out apart, and what deletes in red",
  () =>
    Effect.gen(function* () {
      const asked: unknown[] = [];
      const picked = yield* pressing(iPhone(1, asked));
      expect(picked).toBe("delete");
      expect(asked).toStrictEqual([
        {
          cancelButtonIndex: 2,
          destructiveButtonIndices: [1],
          options: ["Keep", "Delete", "Cancel"],
        },
      ]);
    })
);

it.effect("closing it picks nothing, nor does a phone without one", () =>
  Effect.gen(function* () {
    const closed = yield* pressing(iPhone(2));
    const elsewhere = yield* pressing({
      ...iPhone(0),
      module: () => undefined,
      os: "android",
    });
    expect([closed, elsewhere]).toStrictEqual([null, null]);
  })
);
