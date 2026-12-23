// The system's way to pick an hour: a wheel in the page on iOS, a dialog over
// it on Android, which has no such view and stops the app if asked for one.
import * as Native from "@effect/ui-native/Native";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Component from "effect/ui/Component";
import * as Mount from "effect/ui/Mount";

import { nativeView } from "./view.ts";

interface Picked {
  readonly action: string;
  readonly timestamp: number;
}

interface TimePicker {
  readonly open: (options: {
    readonly display: "default";
    readonly value: number;
  }) => Promise<Picked>;
  readonly dismiss: () => Promise<boolean>;
}

const ask = <A>(method: string, run: () => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (cause) =>
      new Native.DeviceError({ module: "RNCTimePicker", method, cause }),
  });

/** Android's dialog, closed with the view that opened it. */
const Dialog = Mount.make(
  "DateTimeWheel.dialog",
  { args: { at: Schema.Finite } },
  Effect.fn("DateTimeWheel.dialog")(function* (_node: unknown, { at }) {
    const device = yield* Native.Device;
    const picker: TimePicker | undefined = device.module("RNCTimePicker");

    if (device.os !== "android" || picker === undefined) {
      return Option.none<number>();
    }

    yield* Effect.addFinalizer(() =>
      Effect.ignore(ask("dismiss", () => picker.dismiss()))
    );

    // Native refuses when the app has just left the screen: nothing is picked.
    const picked = yield* Effect.option(
      ask("open", () => picker.open({ display: "default", value: at }))
    );

    return picked.pipe(
      Option.filter(({ action }) => action === "timeSetAction"),
      Option.map(({ timestamp }) => timestamp)
    );
  }, Effect.scoped)
);

const wheel = nativeView<{
  readonly change: { readonly timestamp: number };
}>()("dateTimeWheel", {
  viewName: (_, host) => (host.os === "ios" ? "RNDateTimePicker" : "RCTView"),
  defaults: (host) =>
    host.os === "ios"
      ? // The wheel sizes itself around its two columns; stretched, it parks
        // them off to one side.
        { displayIOS: "spinner", height: 168, mode: "time", width: 240 }
      : {},
});

/**
 * Picks the hour of `at`, in milliseconds, on the day `at` is. On Android it
 * opens the dialog as it appears and takes no room; mount it again, under
 * another key, to open the dialog again.
 */
export const DateTimeWheel = <Msg>(
  h: Native.H<Msg>,
  options: {
    readonly at: number;
    readonly locale: string;
    readonly scheme: "light" | "dark";
    readonly onPick: (at: number) => Msg;
  }
) =>
  wheel(h)
    .props({
      date: options.at,
      locale: options.locale,
      themeVariant: options.scheme,
    })
    .on("change", ({ timestamp }) => options.onPick(timestamp))
    .onMount(
      Dialog({ at: options.at }).pipe(
        Mount.map(
          Option.match({
            onNone: () => Component.noop,
            onSome: options.onPick,
          })
        )
      )
    );
