import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";
import { Image } from "@effect/ui-native/kit/Image";
import * as Keyboard from "@effect/ui-native/kit/Keyboard";
import { KeyboardAvoidingView } from "@effect/ui-native/kit/KeyboardAvoidingView";
import * as Native from "@effect/ui-native/Native";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as Command from "effect/ui/Command";
import * as Subscription from "effect/ui/Subscription";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";
import { Glass } from "#kit/Glass";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { theme } from "#kit/theme";
import { Shot } from "#native/PlateCamera";
import { Files } from "#native/services/Files";
import { Photos } from "#native/services/Photos";

import { keeping } from "../shots.ts";
import { FILL, OverPicture } from "./look.ts";

const Message = UiSchema.TaggedEnum({
  /** The picture is ready to be sent, or it cannot be. */
  Shrunk: { uri: Schema.NullOr(Schema.String) },
  Measured: { landscape: Schema.Boolean },
  Typed: { note: Schema.String },
  PressedAnalyse: {},
  PressedRetake: {},
  PressedClose: {},
});

/**
 * Makes the picture small enough to send, and holds both files: they go with
 * the page, however it is left, for the camera leaves megabytes and a plate is
 * personal. One being kept for its meal has moved by the time this looks.
 */
const heldOnce = Effect.fnUntraced(function* (uri: string) {
  const { remove } = yield* Files;
  const { shrink } = yield* Photos;
  yield* Effect.addFinalizer(() => Effect.ignore(remove(uri)));
  // Left while it is being written, the page waits for it to forget it.
  const small = yield* Effect.acquireRelease(
    Effect.orElseSucceed(shrink(uri), () => null),
    (made) =>
      made === null
        ? Effect.void
        : remove(made).pipe(Effect.ignore, Semaphore.withPermit(keeping))
  );

  return Stream.concat(
    Stream.succeed(Message.Shrunk({ uri: small })),
    Stream.never
  );
}, Stream.unwrap);

export const PhotoConfirmationEvents = UiSchema.TaggedEnum({
  Confirmed: {
    /** The small picture. */
    uri: Schema.String,
    /** What the picture does not show, in the person's words. */
    note: Schema.NullOr(Schema.String),
  },
  Retaken: {},
  Closed: {},
});

/**
 * The picture before it is read, with room to say what it does not show. It is
 * made small meanwhile, on the phone: only the person's word spends an analysis.
 */
export const PhotoConfirmation = Native.component({
  name: "PhotoConfirmation",
  props: Schema.Struct({
    shot: Shot,
    /** The analyses left today, null when nothing counts them. */
    remaining: Schema.NullOr(Schema.Int),
    /** Whether the meal is being stored. */
    sending: Schema.Boolean,
    /** Whether the phone could not store it. */
    failed: Schema.Boolean,
  }),
  model: Schema.Struct({
    note: Schema.String,
    small: Schema.NullOr(Schema.String),
    failed: Schema.Boolean,
    /** They confirmed before the picture was ready. */
    waiting: Schema.Boolean,
    landscape: Schema.Boolean,
  }),
  message: Message,
  events: PhotoConfirmationEvents,
  reads: { app: Ambient },
}).make({
  init: ($) =>
    $.set({
      failed: false,
      landscape: false,
      note: "",
      small: null,
      waiting: false,
    }),
  update: {
    Measured: ($, { landscape }) => $.evolve({ landscape }),
    PressedAnalyse: ($) => {
      const { note, small, waiting } = $.model;

      if (waiting) {
        return $.model;
      }

      const left = $.evolve({ waiting: small === null }).run(
        Keyboard.Dismiss.make({}).pipe(Command.asNoop)
      );

      return small === null
        ? left
        : left.emit(
            PhotoConfirmationEvents.Confirmed({
              note: Str.trim(note) || null,
              uri: small,
            })
          );
    },
    PressedClose: ($) => $.emit(PhotoConfirmationEvents.Closed()),
    PressedRetake: ($) => $.emit(PhotoConfirmationEvents.Retaken()),
    Shrunk: ($, { uri }) => {
      if (uri === null) {
        return $.evolve({ failed: true, waiting: false });
      }

      const ready = $.evolve({ small: () => uri, waiting: false });

      return $.model.waiting
        ? ready.emit(
            PhotoConfirmationEvents.Confirmed({
              note: Str.trim($.model.note) || null,
              uri,
            })
          )
        : ready;
    },
    Typed: ($, { note }) => $.evolve({ note }),
  },
  subscriptions: ({ props }) => [
    Subscription.make("shot", props.shot.uri, heldOnce),
  ],
  view: (h, model) => {
    const { insets, language, scheme } = h.reads.app;
    const { color, font, overlay, radius, space, text } = theme(scheme);
    const { remaining, sending, shot } = h.props;
    const failed = model.failed || h.props.failed;
    const waiting = model.waiting || sending;
    const left =
      remaining === 1
        ? t(language, "logging.photoConfirmation.remainingOne")
        : t(language, "logging.photoConfirmation.remainingMany", {
            remaining,
          });

    const top = h.view
      .style({
        flexDirection: "row",
        justifyContent: "space-between",
        paddingHorizontal: space.screen,
        paddingTop: insets.top + space.sm,
      })
      .children(
        OverPicture(h, {
          icon: { name: "close", size: 17, weight: "bold" },
          id: "close",
          label: t(language, "common.close"),
          onPress: Message.PressedClose(),
        }),
        OverPicture(h, {
          icon: { name: "retake", size: 16, weight: "bold" },
          id: "retake",
          label: t(language, "logging.photoConfirmation.retakeLabel"),
          onPress: Message.PressedRetake(),
          says: t(language, "logging.photoConfirmation.retake"),
        })
      );

    // The photo is what gets read; the field only adds what it cannot show.
    const note = Glass(h, { dark: true })
      .style({ borderRadius: 23 })
      .children(
        h.input
          .value(model.note)
          .placeholder(t(language, "logging.photoConfirmation.notePlaceholder"))
          .props({
            accessibilityLabel: t(
              language,
              "logging.photoConfirmation.noteLabel"
            ),
            editable: !waiting,
            keyboardAppearance: "dark",
            maxLength: 300,
            multiline: true,
            placeholderTextColor: overlay.onGlassDim,
          })
          .style({
            ...text.label,
            ...font.body,
            color: overlay.onGlass,
            maxHeight: 110,
            minHeight: 46,
            paddingBottom: 12,
            paddingHorizontal: space.lg,
            paddingTop: 12,
            textAlignVertical: "top",
          })
          .on("input", ({ value }) => Message.Typed({ note: value }))
      );

    const trouble = Glass(h, { dark: true })
      .style({
        borderRadius: radius.tile,
        paddingHorizontal: space.lg,
        paddingVertical: 10,
      })
      .children(
        Text(h, "label")
          .prop("role", "alert")
          .style({ color: overlay.onGlass })
          .children(t(language, "logging.photoConfirmation.failed"))
      );

    const analyse = Tap(h, {
      disabled: waiting || failed,
      id: "analyse",
      onPress: Message.PressedAnalyse(),
      state: { busy: waiting },
    })
      .props({
        accessibilityHint: remaining === null ? undefined : left,
        accessibilityLabel: t(
          language,
          "logging.photoConfirmation.analyseLabel"
        ),
      })
      .style({
        alignItems: "center",
        backgroundColor: color.primaryFill,
        borderRadius: 26,
        flexDirection: "row",
        gap: space.sm,
        justifyContent: "center",
        minHeight: 52,
      })
      .children(
        waiting && ActivityIndicator(h, { props: { color: color.onPrimary } }),
        Text(h, "button", "onPrimary").children(
          waiting
            ? t(language, "logging.photoConfirmation.preparing")
            : t(language, "logging.photoConfirmation.analyse")
        ),
        !waiting &&
          remaining !== null &&
          Text(h, "caption", "onPrimary")
            .style({ opacity: 0.85 })
            .children(`· ${left}`)
      );

    return h.view.style({ backgroundColor: overlay.camera, flex: 1 }).children(
      Image(h, {
        // A plate shot on the phone fills it; a landscape one is shown whole.
        resizeMode: model.landscape ? "contain" : "cover",
        source: { uri: shot.uri },
      })
        .prop(
          "accessibilityLabel",
          t(language, "logging.photoConfirmation.photo")
        )
        .style(FILL)
        .on("load", ({ source }) =>
          Message.Measured({ landscape: source.width > source.height })
        ),
      KeyboardAvoidingView(h, {
        view: ({ root }) =>
          root(
            h.view.style({ flex: 1, justifyContent: "space-between" })
          ).children(
            top,
            h.view
              .style({
                gap: 10,
                paddingBottom: insets.bottom + space.md,
                paddingHorizontal: space.md,
              })
              .children(note, failed && trouble, analyse)
          ),
      })
    );
  },
});
