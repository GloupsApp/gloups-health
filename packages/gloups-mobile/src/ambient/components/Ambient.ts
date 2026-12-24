import * as AccessibilityInfo from "@effect/ui-native/kit/AccessibilityInfo";
import * as Appearance from "@effect/ui-native/kit/Appearance";
import * as AppState from "@effect/ui-native/kit/AppState";
import * as Dimensions from "@effect/ui-native/kit/Dimensions";
import * as StatusBar from "@effect/ui-native/kit/StatusBar";
import * as Native from "@effect/ui-native/Native";
import { Language } from "@gloups/domain/rules/language";
import { app as colors } from "@gloups/ui/tokens";
import * as Effect from "effect/Effect";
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
  insets: Insets.Insets,
  reduceMotion: Schema.Boolean,
  reduceTransparency: Schema.Boolean,
  os: Schema.String,
  /** The thinnest line this screen draws sharply, in points. */
  hairline: Schema.Finite,
});
export type Surroundings = typeof Surroundings.Type;

/** Read before the first screen is drawn, so none is drawn twice. */
export const initial = Effect.gen(function* () {
  const { os } = yield* Native.Device;
  const {
    window: { scale },
  } = yield* Dimensions.get;
  const locales = yield* Locales;
  const speech = speechOf({
    choice: yield* languageChoice,
    phone: yield* locales.current,
  });

  return Surroundings.make({
    ...speech,
    hairline: Dimensions.roundToPixel(0.4, scale) || 1 / scale,
    insets: yield* Insets.initial,
    os,
    reduceMotion: yield* AccessibilityInfo.isEnabled("reduceMotion"),
    reduceTransparency:
      yield* AccessibilityInfo.isEnabled("reduceTransparency"),
    scheme: yield* Appearance.get,
  });
});

/** The window shows behind every transition: in the dark it must not flash. */
export class PaintWindow extends Command.Service<PaintWindow>()(
  "ambient/PaintWindow",
  { args: { scheme: Scheme } }
) {
  static readonly layer = this.toLayer(
    Effect.map(
      SystemBackground,
      (background) =>
        ({ scheme }) =>
          background.set(colors[scheme].background)
    )
  );
}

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
  ChangedInsets: { insets: Insets.Insets },
  ChangedMotion: { reduceMotion: Schema.Boolean },
  ChangedScheme: { scheme: Scheme },
  /** The person chose a language, or their phone did. */
  ChangedSpeech: { language: Language, locale: Schema.String },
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
    CameBack: ($) => $.run(...paint($.model.scheme)),
    ChangedInsets: ($, { insets }) => $.evolve({ insets: () => insets }),
    ChangedMotion: ($, { reduceMotion }) => $.evolve({ reduceMotion }),
    ChangedScheme: ($, { scheme }) =>
      scheme === $.model.scheme
        ? $.model
        : $.evolve({ scheme: () => scheme }).run(...paint(scheme)),
    ChangedSpeech: ($, { language, locale }) =>
      $.evolve({ language: () => language, locale }),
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
    Appearance.onChange((scheme) => AmbientMessage.ChangedScheme({ scheme })),
    AccessibilityInfo.onChange("reduceMotion", (reduceMotion) =>
      AmbientMessage.ChangedMotion({ reduceMotion })
    ),
    AccessibilityInfo.onChange("reduceTransparency", (reduceTransparency) =>
      AmbientMessage.ChangedTransparency({ reduceTransparency })
    ),
  ],
});
