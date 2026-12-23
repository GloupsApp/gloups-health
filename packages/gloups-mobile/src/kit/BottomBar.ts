import { Glass } from "./Glass.ts";
import { type Look, theme } from "./theme.ts";

/**
 * The bar across the bottom that holds a screen's closing actions. Lay it out
 * after the scroll view and not over it: the content ends at its edge, and its
 * tint keeps what is behind the glass from being read through it.
 */
export const BottomBar = <Msg>(h: Look<Msg>) => {
  const { hairline, insets, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return Glass(h, {
    fallback: color.background,
    tint: `${color.background}d9`,
  })
    .style({
      gap: space.sm,
      paddingBottom: Math.max(insets.bottom, space.md),
      paddingHorizontal: space.screen,
      paddingTop: space.md,
    })
    .children(
      h.view.style({
        backgroundColor: color.line,
        height: hairline,
        left: 0,
        position: "absolute",
        right: 0,
        top: 0,
      })
    );
};
