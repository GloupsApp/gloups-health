import { Image } from "@effect/ui-native/kit/Image";

import { Icon } from "#kit/Icon";
import { type Look, theme, type Tone } from "#kit/theme";

import { pictureOf } from "../product.ts";

/**
 * The packaging of a product, shown whole, or a box when nobody has a picture
 * of it. It is how a product is recognised on a shelf.
 */
export const Packaging = <Msg>(
  h: Look<Msg>,
  {
    behind = "surface",
    product,
    radius = 10,
    size,
  }: {
    readonly product: Parameters<typeof pictureOf>[0];
    /** Of its sides, in points. */
    readonly size: number;
    readonly radius?: number | undefined;
    /** What the box is drawn on. */
    readonly behind?: Tone | undefined;
  }
) => {
  const { color } = theme(h.reads.app.scheme);
  const uri = pictureOf(product);

  return uri === null
    ? h.view
        .style({
          alignItems: "center",
          backgroundColor: color[behind],
          borderCurve: "continuous",
          borderRadius: radius,
          height: size,
          justifyContent: "center",
          width: size,
        })
        .children(
          Icon({
            color: color.inkTertiary,
            name: "package",
            size: Math.round(size * 0.45),
            weight: "light",
          })
        )
    : Image(h, { resizeMode: "contain", source: { uri } }).style({
        // Most packagings are photographed on white, in the dark too.
        backgroundColor: "#FFFFFF",
        borderRadius: radius,
        height: size,
        width: size,
      });
};
