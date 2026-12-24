import * as AccessibilityInfo from "@effect/ui-native/kit/AccessibilityInfo";
import * as Appearance from "@effect/ui-native/kit/Appearance";
import * as AppState from "@effect/ui-native/kit/AppState";
import * as Dimensions from "@effect/ui-native/kit/Dimensions";
import * as StatusBar from "@effect/ui-native/kit/StatusBar";
import * as Native from "@effect/ui-native/Native";
import { Language } from "@gloups/domain/rules/language";
import { app as colors } from "@gloups/ui/tokens";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Subscription from "effect/ui/Subscription";
import * as UiSchema from "effect/ui/UiSchema";

import { languageChoice } from "#i18n/choice";
import { speechOf } from "#i18n/language";
import * as Insets from "#native/Insets";
import { Locales } from "#native/services/Locales";
import { SystemBackground } from "#native/services/SystemBackground";

export const Scheme = Schema.Literals(["light", "dark"]);
export type Scheme = typeof Scheme.Type;

/** What the phone and the person's settings ask of every screen. */
export const Surroundings = Schema.Struct({
  scheme: Scheme,
  language: Language,
  /** What dates and numbers are written for, such as `fr-CA`. */
  locale: Schema.String,
  /** Whether the phone's clock is set to 24 hours. */
  hours24: Schema.Boolean,
  /**
   * Whether the text is so large that two things side by side leave each other
   * no room: a row then stands its parts one over the other.
   */
  largeText: Schema.Boolean,
  insets: Insets.Insets,
  reduceMotion: Schema.Boolean,
  reduceTransparency: Schema.Boolean,
  os: Schema.String,
  /** The thinnest line this screen draws sharply, in points. */
  hairline: Schema.Finite,
});
export type Surroundings = typeof Surroundings.Type;

/** Past the largest of the sizes iOS offers to everyone, 1.35. */
const isLarge = ({ window }: Dimensions.Dimensions): boolean =>
  window.fontScale >= 1.5;

/** Read before the first screen is drawn, so none is drawn twice. */
export const initial = Effect.gen(function* () {
  const { os } = yield* Native.Device;
  const dimensions = yield* Dimensions.get;
  const { scale } = dimensions.window;
  const locales = yield* Locales;
  const speech = speechOf({
    choice: yield* languageChoice,
    phone: yield* locales.current,
  });

  return Surroundings.make({
    ...speech,
    hairline: Dimensions.roundToPixel(0.4, scale) || 1 / scale,
    hours24: yield* locales.hours24,
    insets: yield* Insets.initial,
    largeText: isLarge(dimensions),
    os,
    reduceMotion: yield* AccessibilityInfo.isEnabled("reduceMotion"),
    reduceTransparency:
      yield* AccessibilityInfo.isEnabled("reduceTransparency"),
    scheme: yield* Appearance.get,
  });
});

/** The window shows behind every transition: in the dark it must not flash. */
class PaintWindow extends Command.Service<PaintWindow>()(
  "ambient/PaintWindow",
  { args: { scheme: Scheme } }
) {}

/** Someone can change the clock in the phone's settings, and come back. */
class ReadClock extends Command.Service<ReadClock>()("ambient/ReadClock", {
  success: Schema.Boolean,
}) {}

const ReadClockLive = ReadClock.toLayer(
  Effect.map(
    Locales,
    ({ hours24 }) =>
      () =>
        hours24
  )
);

const PaintWindowLive = PaintWindow.toLayer(
  Effect.map(
    SystemBackground,
    (background) =>
      ({ scheme }) =>
        background.set(colors[scheme].background)
  )
);

/** What the commands of {@link Ambient} need. */
export const AmbientLive = Layer.merge(PaintWindowLive, ReadClockLive);

/** The window, and the clock that is drawn over it. */
const paint = (scheme: Scheme) =>
  [
    PaintWindow.make({ scheme }),
    StatusBar.SetStyle.make({
      style: scheme === "dark" ? "light-content" : "dark-content",
    }).pipe(Command.asNoop),
  ] as const;

export const AmbientMessage = UiSchema.TaggedEnum({
  /** Once Back has left the app, Android gives it a new window. */
  CameBack: {},
  ChangedClock: { hours24: Schema.Boolean },
  ChangedInsets: { insets: Insets.Insets },
  ChangedMotion: { reduceMotion: Schema.Boolean },
  ChangedScheme: { scheme: Scheme },
  /** The person chose a language, or their phone did. */
  ChangedSpeech: { language: Language, locale: Schema.String },
  ChangedTextSize: { largeText: Schema.Boolean },
  ChangedTransparency: { reduceTransparency: Schema.Boolean },
});

/**
 * The {@link Surroundings}, hosted on the app. A component that draws with the
 * kit reads them as `app`: `reads: { app: Ambient }`.
 */
export const Ambient = Component.define({
  name: "Ambient",
  props: Schema.Struct({ initial: Surroundings }),
  model: Surroundings,
  message: AmbientMessage,
  shares: {
    value: ({ model }) => model,
    receives: ["ChangedInsets", "ChangedSpeech"],
  },
}).make({
  init: ($) => $.set($.props.initial).run(...paint($.props.initial.scheme)),
  update: {
    CameBack: ($) =>
      $.run(
        ...paint($.model.scheme),
        ReadClock.make().pipe(
          Command.map((hours24) => AmbientMessage.ChangedClock({ hours24 }))
        )
      ),
    ChangedClock: ($, { hours24 }) => $.evolve({ hours24 }),
    ChangedInsets: ($, { insets }) => $.evolve({ insets: () => insets }),
    ChangedMotion: ($, { reduceMotion }) => $.evolve({ reduceMotion }),
    ChangedScheme: ($, { scheme }) =>
      scheme === $.model.scheme
        ? $.model
        : $.evolve({ scheme: () => scheme }).run(...paint(scheme)),
    ChangedSpeech: ($, { language, locale }) =>
      $.evolve({ language: () => language, locale }),
    ChangedTextSize: ($, { largeText }) => $.evolve({ largeText }),
    ChangedTransparency: ($, { reduceTransparency }) =>
      $.evolve({ reduceTransparency }),
  },
  subscriptions: () => [
    Subscription.make(
      "ambient/cameBack",
      AppState.changes.pipe(
        Stream.filter((state) => state === "active"),
        Stream.map(() => AmbientMessage.CameBack())
      )
    ),
    Dimensions.onChange((dimensions) =>
      AmbientMessage.ChangedTextSize({ largeText: isLarge(dimensions) })
    ),
    Appearance.onChange((scheme) => AmbientMessage.ChangedScheme({ scheme })),
    AccessibilityInfo.onChange("reduceMotion", (reduceMotion) =>
      AmbientMessage.ChangedMotion({ reduceMotion })
    ),
    AccessibilityInfo.onChange("reduceTransparency", (reduceTransparency) =>
      AmbientMessage.ChangedTransparency({ reduceTransparency })
    ),
  ],
});
