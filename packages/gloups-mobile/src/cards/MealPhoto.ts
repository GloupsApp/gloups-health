import { Image } from "@effect/ui-native/kit/Image";
import * as Native from "@effect/ui-native/Native";
import { MealSource, MealType } from "@gloups/domain/rules/meal";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { DishArt } from "#kit/DishArt";
import { type Look, theme } from "#kit/theme";
import * as Svg from "#native/Svg";

import { FindPhoto, imageOf, PhotoSource, widthFor } from "./FindPhoto.ts";

/**
 * What stands in for a photo: not one plate for everything, since a glance at
 * the journal should tell breakfast from dinner without reading a word.
 */
const GLYPH: Readonly<Record<MealType, string>> = {
  breakfast:
    "M6 8.5h9a3.5 3.5 0 0 1 0 7H6zM6 8.5v7M15.5 10h1.5a2.5 2.5 0 0 1 0 5H15.5M5 19h12",
  dinner: "M7 4v7a2 2 0 0 0 4 0V4M9 11v9M17 4c-1.5 1.5-2 3-2 5s.5 2.5 2 2.5V20",
  lunch: "M4 12.5a8 8 0 0 0 16 0zM3 12.5h18",
  snack: "M12 4.5 14 9l5 .6-3.7 3.4 1 4.9L12 15.5 7.7 17.9l1-4.9L5 9.6 10 9z",
};

const Plate = Schema.Struct({
  mealType: MealType,
  source: MealSource,
  /** Chooses the drawing that replaces a photo. Without it, an outline does. */
  title: Schema.optional(Schema.String),
  /** Of its sides, in points. */
  size: Schema.Finite,
  radius: Schema.Finite,
});
type Plate = typeof Plate.Type;

const Outline = <Msg>(h: Look<Msg>, { mealType, radius, size }: Plate) => {
  const { color } = theme(h.reads.app.scheme);

  return h.view
    .style({
      alignItems: "center",
      backgroundColor: color.surface,
      borderRadius: radius,
      height: size,
      justifyContent: "center",
      width: size,
    })
    .children(
      Svg.Svg({ height: size / 2, viewBox: [0, 0, 24, 24], width: size / 2 })
        .props({
          accessibilityElementsHidden: true,
          importantForAccessibility: "no-hide-descendants",
        })
        .children(
          Svg.Path.props({
            d: GLYPH[mealType],
            fill: "none",
            stroke: color.inkTertiary,
            strokeLinecap: "round",
            strokeWidth: 1.7,
          })
        )
    );
};

const Drawing = <Msg>(h: Look<Msg>, plate: Plate) =>
  plate.title === undefined
    ? Outline(h, plate)
    : DishArt(h, { ...plate, title: plate.title });

const Message = UiSchema.TaggedEnum({
  Found: { photo: Schema.NullOr(PhotoSource) },
  Failed: {},
});

const Photo = Native.component({
  name: "MealPhoto",
  props: Schema.Struct({ ...Plate.fields, photo: Schema.String }),
  model: Schema.Struct({
    photo: Schema.NullOr(PhotoSource),
    failed: Schema.Boolean,
  }),
  message: Message,
  reads: { app: Ambient },
}).make({
  init: ($) =>
    $.set({ failed: false, photo: null }).run(
      FindPhoto.make({
        key: $.props.photo,
        width: widthFor($.props.size),
      }).pipe(Command.map((photo) => Message.Found({ photo })))
    ),
  update: {
    Failed: ($) => $.evolve({ failed: true }),
    Found: ($, { photo }) => $.set({ failed: photo === null, photo }),
  },
  view: (h, { failed, photo }) => {
    const { radius, size, source } = h.props;

    if (failed) {
      return Drawing(h, h.props);
    }

    // The drawing of a dish, flashing before the photo, would read as a mistake.
    if (photo === null) {
      return Outline(h, h.props);
    }

    // A barcode's photo is the packaging, shown whole and not cut to a square.
    const whole = source === "barcode";

    return Image(h, {
      resizeMethod: "resize",
      resizeMode: whole ? "contain" : "cover",
      source: imageOf(photo),
    })
      .on("error", Message.Failed())
      .style({
        backgroundColor: whole
          ? "#FFFFFF"
          : theme(h.reads.app.scheme).color.surface,
        borderRadius: radius,
        height: size,
        width: size,
      });
  },
});

/**
 * One photo of a meal in a square, or a drawing when it has none or it cannot
 * be shown: an empty square reads as a bug. `photo` is one of the meal's
 * `photos`.
 */
export const MealPhoto = <Msg>(
  h: Look<Msg>,
  { photo, ...plate }: Plate & { readonly photo: string | undefined }
) =>
  photo === undefined
    ? Drawing(h, plate)
    : Photo(h, {
        fallback: () => Drawing(h, plate),
        key: `${photo}:${plate.size}`,
        props: { ...plate, photo },
      });
