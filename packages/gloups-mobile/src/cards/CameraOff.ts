import * as AppState from "@effect/ui-native/kit/AppState";
import * as Native from "@effect/ui-native/Native";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Command from "effect/ui/Command";

import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Glass } from "#kit/Glass";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import * as Camera from "#native/PlateCamera";

export const CameraPermission = Schema.Struct({
  granted: Schema.Boolean,
  /** Once false, only the system's settings can allow the camera. */
  canAskAgain: Schema.Boolean,
});
export type CameraPermission = typeof CameraPermission.Type;

const answered = (
  asked: Effect.Effect<CameraPermission, Native.DeviceError>
): Effect.Effect<CameraPermission> =>
  asked.pipe(
    Effect.map(({ canAskAgain, granted }) => ({ canAskAgain, granted })),
    // A phone that cannot say is asked again by the person.
    Effect.orElseSucceed(() => ({ canAskAgain: true, granted: false }))
  );

/**
 * Whether the camera is allowed, for the way back to the app. Only a yes is
 * news: what the system says of a no may be the answer to its last question,
 * and `AskForCamera` knows better whether it asks again.
 */
export const ReadCamera = Command.make("camera.read", {}, () =>
  answered(Camera.permission)
);

/**
 * Has the system ask for the camera, unless it is allowed. One that no longer
 * asks answers at once and shows nothing; only its answer tells, since Android's
 * module keeps "blocked" from the last question whatever the settings say now.
 * A page runs it as it opens, over no words of ours: Apple refuses a screen
 * before its question that can be left, or that says "Allow". Never on the way
 * back to the app: Android's question itself brings the app back, and would
 * come again for ever.
 */
export const AskForCamera = Command.make(
  "camera.ask",
  {},
  Effect.fnUntraced(function* () {
    const { os } = yield* Native.Device;
    const before = yield* Effect.orElseSucceed(Camera.permission, () => null);

    if (before?.granted === true) {
      return { canAskAgain: true, granted: true };
    }

    // Android's question is a screen of its own, which the app goes behind.
    const behind = yield* AppState.changes.pipe(
      Stream.filter((state) => state !== "active"),
      Stream.runHead,
      Effect.forkChild({ startImmediately: true })
    );
    const answer = yield* answered(Camera.requestPermission);
    const wasAsked = behind.pollUnsafe() !== undefined;
    yield* Fiber.interrupt(behind);

    // Android can ask twice, and calls "blocked" a question closed with no
    // answer, which it will ask again. One truly refused twice was not blocked
    // before the second.
    return os === "android" &&
      (before?.status === "undetermined" ||
        (before?.canAskAgain === false && wasAsked))
      ? { ...answer, canAskAgain: true }
      : answer;
  })
);

/**
 * What stands where the camera would once the person refused it: why it is
 * wanted, how to turn it on, and how to go on without it.
 */
export const CameraOff = <Msg>(
  h: Look<Msg>,
  {
    canAskAgain,
    onAsk,
    onClose,
    onSettings,
    onWithout,
    why,
    without,
  }: {
    readonly canAskAgain: boolean;
    readonly why: string;
    /** The way to do the same with no camera. */
    readonly without: string;
    readonly onAsk: Msg;
    readonly onSettings: Msg;
    readonly onWithout: Msg;
    readonly onClose: Msg;
  }
) => {
  const { insets, language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return h.view
    .style({
      alignItems: "center",
      backgroundColor: color.background,
      flex: 1,
      justifyContent: "center",
      paddingHorizontal: 32,
    })
    .children(
      h.view
        .style({
          alignItems: "center",
          backgroundColor: color.surface,
          borderRadius: 26,
          height: 52,
          justifyContent: "center",
          width: 52,
        })
        .children(Icon({ color: color.accentText, name: "camera", size: 24 })),
      Heading(h, "heading")
        .style({ marginTop: space.md, textAlign: "center" })
        .children(t(language, "logging.cameraOff.title")),
      Text(h, "body", "inkSecondary")
        .style({ marginTop: space.sm, textAlign: "center" })
        .children(why),
      h.view
        .style({ alignSelf: "stretch", gap: space.sm, marginTop: space.xl })
        .children(
          // Only Android asks a second time.
          canAskAgain
            ? Button(h, {
                id: "ask",
                label: t(language, "common.continue"),
                onPress: onAsk,
              })
            : Button(h, {
                id: "settings",
                label: t(language, "common.openSettings"),
                onPress: onSettings,
              }),
          Button(h, {
            icon: "keyboard",
            id: "without",
            label: without,
            onPress: onWithout,
            variant: "secondary",
          })
        ),
      Tap(h, { id: "close", onPress: onClose })
        .prop("accessibilityLabel", t(language, "common.close"))
        .style({
          left: space.screen,
          position: "absolute",
          top: insets.top + space.sm,
        })
        .children(
          Glass(h, { interactive: true })
            .style({
              alignItems: "center",
              borderRadius: 22,
              height: 44,
              justifyContent: "center",
              width: 44,
            })
            .children(
              Icon({
                color: color.ink,
                name: "close",
                size: 17,
                weight: "bold",
              })
            )
        )
    );
};
