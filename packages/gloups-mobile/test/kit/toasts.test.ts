import * as Native from "@effect/ui-native/Native";
import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { TestClock } from "effect/testing";
import { Locator } from "effect/ui/testing";
import * as UiSchema from "effect/ui/UiSchema";

import { ToastHost } from "../../src/kit/ToastHost.ts";
import { Toasts, ToastsMessage } from "../../src/kit/Toasts.ts";
import { bench, labelled, phone, withProp } from "./bench.ts";

const Pressed = UiSchema.TaggedEnum({ Pressed: { name: Schema.String } });
const undone: string[] = [];

/** A page that says something and leaves at once, as one that deletes does. */
const Page = Native.component({
  name: "Page",
  model: Schema.Null,
  message: Pressed,
}).make({
  init: () => null,
  update: {
    Pressed: ($, { name }) =>
      $.send(
        Toasts,
        ToastsMessage.Shown({
          toast: {
            message: name,
            ...(name === "Deleted" && {
              action: {
                label: "Undo",
                run: Effect.sync(() => void undone.push(name)),
              },
            }),
          },
        })
      ),
  },
  view: (h) =>
    h.view.children(
      Arr.map(["Deleted", "Saved"], (name) =>
        h.view
          .key(name)
          .prop("testID", name)
          .on("press", Pressed.Pressed({ name }))
      ),
      ToastHost(h, {})
    ),
});

const shown = Effect.gen(function* () {
  const drawn = yield* bench((h) => Toasts(h, { view: () => Page(h, {}) }));

  return {
    ...drawn,
    show: (name: string) =>
      drawn.play.fire(Locator.testId(name), "press", { x: 0, y: 0 }),
  };
});

layer(phone, { buildPerTest: true })("a toast", (it) => {
  it.effect("leaves after 3.5 seconds, and a new one has its own time", () =>
    Effect.gen(function* () {
      const { play, show } = yield* shown;
      yield* show("Saved");
      yield* TestClock.adjust("3 seconds");
      yield* show("Saved");
      yield* TestClock.adjust("3 seconds");
      yield* play.expect(Locator.text("Saved")).toExist();
      yield* TestClock.adjust("500 millis");
      // Native says when it has slid away.
      yield* play.fire(withProp("maxWidth")(480), "animationEnd", {});
      yield* play.expect(Locator.text("Saved")).toBeAbsent();
    })
  );

  it.effect("runs its way back once, and goes away", () =>
    Effect.gen(function* () {
      undone.length = 0;
      const { play, press, show } = yield* shown;
      yield* show("Deleted");
      yield* TestClock.adjust("5 seconds");
      yield* press("Undo");

      expect(undone).toStrictEqual(["Deleted"]);
      yield* play.expect(labelled("Undo")).toBeAbsent();
    })
  );

  it.effect("is said aloud, with its way back", () =>
    Effect.gen(function* () {
      const device = yield* TestDevice.TestDevice;
      const { show } = yield* shown;
      yield* show("Deleted");

      expect(device.log()).toContainEqual(
        expect.objectContaining({ announcement: "Deleted. Undo available." })
      );
    })
  );
});
