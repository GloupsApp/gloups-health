import type { Gesture } from "@effect/ui-native/kit/Pan";
import { expect, layer } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import { TestClock } from "effect/testing";
import { Locator } from "effect/ui/testing";

import { SwipeRow } from "../../src/kit/SwipeRow.ts";
import type { Look } from "../../src/kit/theme.ts";
import { UndoRow } from "../../src/kit/UndoRow.ts";
import { bench, benchIn, phone, type Said, say } from "./bench.ts";

const row = (h: Look<Said>) =>
  SwipeRow(h, {
    onEmit: { Picked: ({ name }) => say(name) },
    props: {
      actions: [
        {
          accessibilityLabel: "Delete soup",
          fill: "danger",
          label: "Delete",
          name: "delete",
        },
      ],
    },
    slots: { row: h.view.prop("testID", "soup").on("press", say("opened")) },
  });

const gesture = (dx: number, vx = 0): Gesture => ({
  dx,
  dy: 0,
  moveX: 0,
  moveY: 0,
  numberActiveTouches: 0,
  vx,
  vy: 0,
  x0: 0,
  y0: 0,
});

const sliding = Locator.make("the row that slides", (root) =>
  Arr.filter(
    Locator.elements(root),
    ({ props }) =>
      typeof props?.["animationName"] === "string" &&
      props["role"] === undefined
  )
);

layer(phone, { buildPerTest: true })("a row that slides", (it) => {
  const swiped = Effect.gen(function* () {
    const drawn = yield* bench(row);
    const actions = Locator.make("the actions", (root) =>
      Arr.filter(
        Locator.elements(root),
        ({ props }) => props?.["importantForAccessibility"] !== undefined
      )
    );
    yield* drawn.play.fire(actions, "layout", {
      layout: { height: 50, width: 100, x: 0, y: 0 },
    });

    return {
      ...drawn,
      open: () => drawn.props(actions)["importantForAccessibility"] === "auto",
      /** What a touch on the row reaches: itself, or only what slides it. */
      reach: () => drawn.props(sliding)["pointerEvents"],
      swipe: (dx: number, vx?: number) =>
        drawn.play.fire(sliding, "panEnd", gesture(dx, vx)),
    };
  });

  it.effect("opens past 40 points at half the finger's speed", () =>
    Effect.gen(function* () {
      const drawn = yield* swiped;
      const before = drawn.open();
      yield* drawn.swipe(-78);
      // It goes back by itself, with nothing to say.
      yield* drawn.play.expectIgnored();
      const short = drawn.open();
      yield* drawn.swipe(-90);

      expect([before, short, drawn.open()]).toStrictEqual([false, false, true]);
    })
  );

  it.effect("opens with a flick, and closes the same way", () =>
    Effect.gen(function* () {
      const drawn = yield* swiped;
      yield* drawn.swipe(-30, -2);
      const flicked = drawn.open();
      yield* drawn.swipe(30, 2);

      expect([flicked, drawn.open()]).toStrictEqual([true, false]);
    })
  );

  it.effect("closes under a tap, which does not reach the row", () =>
    Effect.gen(function* () {
      const drawn = yield* swiped;
      const closed = drawn.reach();
      yield* drawn.swipe(-100);
      const open = drawn.reach();
      yield* drawn.play.fire(sliding, "press", { x: 0, y: 0 });

      expect([closed, open, drawn.reach()]).toStrictEqual([
        "auto",
        "box-only",
        "auto",
      ]);
      expect([drawn.said(), drawn.open()]).toStrictEqual([[], false]);
      yield* drawn.play.fire(Locator.testId("soup"), "press", { x: 0, y: 0 });
      expect(drawn.said()).toStrictEqual(["opened"]);
    })
  );

  it.effect("closes as it says which action was picked", () =>
    Effect.gen(function* () {
      const drawn = yield* swiped;
      yield* drawn.swipe(-100);
      yield* drawn.press("Delete soup");

      expect([drawn.said(), drawn.open()]).toStrictEqual([["delete"], false]);
    })
  );
});

const undo = (h: Look<Said>) =>
  UndoRow(h, {
    onEmit: { Expired: () => say("gone"), Undone: () => say("undone") },
    props: { name: "Soupe" },
  });

layer(phone, { buildPerTest: true })("a removal", (it) => {
  it.effect("can be taken back, then no more after six seconds", () =>
    Effect.gen(function* () {
      const drawn = yield* benchIn({ language: "fr" })(undo);
      yield* drawn.play.expect(Locator.text("Soupe retiré")).toExist();
      yield* drawn.press("Annuler, remettre Soupe");
      yield* TestClock.adjust("6 seconds");

      expect(drawn.said()).toStrictEqual(["undone", "gone"]);
    })
  );
});
