import * as AccessibilityInfo from "@effect/ui-native/kit/AccessibilityInfo";
import * as Appearance from "@effect/ui-native/kit/Appearance";
import * as Dimensions from "@effect/ui-native/kit/Dimensions";
import * as StatusBar from "@effect/ui-native/kit/StatusBar";
import * as Native from "@effect/ui-native/Native";
import { Language } from "@gloups/domain/rules/language";
import { app as colors } from "@gloups/ui/tokens";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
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

export const AmbientMessage = UiSchema.TaggedEnum({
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
  init: ($) =>
    $.set($.props.initial).run(
      PaintWindow.make({ scheme: $.props.initial.scheme })
    ),
  update: {
    ChangedInsets: ($, { insets }) => $.evolve({ insets: () => insets }),
    ChangedMotion: ($, { reduceMotion }) => $.evolve({ reduceMotion }),
    ChangedScheme: ($, { scheme }) =>
      scheme === $.model.scheme
        ? $.model
        : $.evolve({ scheme: () => scheme }).run(PaintWindow.make({ scheme })),
    ChangedSpeech: ($, { language, locale }) =>
      $.evolve({ language: () => language, locale }),
    ChangedTransparency: ($, { reduceTransparency }) =>
      $.evolve({ reduceTransparency }),
  },
  subscriptions: ({ model }) => [
    Appearance.onChange((scheme) => AmbientMessage.ChangedScheme({ scheme })),
    AccessibilityInfo.onChange("reduceMotion", (reduceMotion) =>
      AmbientMessage.ChangedMotion({ reduceMotion })
    ),
    AccessibilityInfo.onChange("reduceTransparency", (reduceTransparency) =>
      AmbientMessage.ChangedTransparency({ reduceTransparency })
    ),
    StatusBar.configure({
      style: model.scheme === "dark" ? "light-content" : "dark-content",
    }),
  ],
});
