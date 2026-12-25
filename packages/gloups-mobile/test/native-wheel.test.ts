import { expect, layer } from "@effect/vitest";
import { eventually } from "@gloups/domain/testing/turns";
import * as Effect from "effect/Effect";
import { TestHost } from "effect/ui/testing";
import { type Mock, vi } from "vitest";

import { DateTimeWheel } from "../src/native/DateTimeWheel.ts";
import { draw, type Os, say } from "./native-views/phone.ts";

const noon = Date.UTC(2026, 11, 23, 12);
const later = noon + 60_000;

/** Shows the wheel until the state says `closed`. */
const wheel = (os: Os, picker: object = {}) =>
  draw(
    os,
    (h, state) =>
      state !== "closed" &&
      DateTimeWheel(h, {
        at: noon,
        locale: "fr-FR",
        onPick: say,
        scheme: "dark",
      }),
    { RNCTimePicker: picker }
  );

const answering = (answer: object) => ({
  dismiss: vi.fn(() => Promise.resolve(true)),
  open: vi.fn(() => Promise.resolve(answer)),
});

/** Waits until the dialog has answered, whatever it said. */
const closed = (picker: { readonly dismiss: Mock }) =>
  eventually(
    Effect.sync(() => {
      expect(picker.dismiss).toHaveBeenCalledOnce();
    })
  );

layer(TestHost.layer())("the wheel", (it) => {
  it.effect("on iOS, turns in the page and opens nothing", () =>
    Effect.gen(function* () {
      const picker = answering({});
      const phone = yield* wheel("ios", picker);
      const view = phone.first("RNDateTimePicker");

      yield* phone.fire(view, "topChange", { timestamp: later, utcOffset: 0 });

      expect(view.props).toMatchObject({
        date: noon,
        displayIOS: "spinner",
        locale: "fr-FR",
        mode: "time",
        themeVariant: "dark",
      });

      expect(phone.said()).toBe(later);
      expect(picker.open).not.toHaveBeenCalled();
    })
  );

  it.effect("on Android, opens the dialog and gives the hour set", () =>
    Effect.gen(function* () {
      const picker = answering({ action: "timeSetAction", timestamp: later });
      const phone = yield* wheel("android", picker);

      // The dialog answers after the page is drawn.
      yield* eventually(
        Effect.sync(() => {
          expect(phone.said()).toBe(later);
        })
      );

      expect(phone.all("RNDateTimePicker")).toStrictEqual([]);
      expect(picker.open).toHaveBeenCalledExactlyOnceWith({
        display: "default",
        value: noon,
      });
    })
  );

  it.effect("on Android, says nothing when the dialog is dismissed", () =>
    Effect.gen(function* () {
      const picker = answering({ action: "dismissedAction" });
      const phone = yield* wheel("android", picker);
      yield* closed(picker);

      expect(phone.said()).toBeNull();
    })
  );

  it.effect("on Android, survives a dialog that cannot open", () =>
    Effect.gen(function* () {
      const picker = {
        ...answering({}),
        open: () => Promise.reject(new Error("no activity")),
      };
      const phone = yield* wheel("android", picker);
      yield* closed(picker);

      expect(phone.said()).toBeNull();
    })
  );

  it.effect("on Android, closes the dialog with the page", () =>
    Effect.gen(function* () {
      const picker = {
        ...answering({}),
        // Still open: no answer yet.
        open: () => Promise.race<object>([]),
      };
      const phone = yield* wheel("android", picker);
      const before = picker.dismiss.mock.calls.length;

      yield* phone.show("closed");

      expect([before, picker.dismiss.mock.calls.length]).toStrictEqual([0, 1]);
    })
  );
});
