import { floatingCover } from "./floating.ts";
import { type Look, theme } from "./theme.ts";

/**
 * A page that scrolls, with the app's margins. In a tab or a pushed screen it
 * starts below the clock; `sheet` is for the body of a `Sheet`, whose header
 * is already there. Use it in place of `h.scroll`: iOS only makes room for the
 * clock, and only lets short content bounce, when told to.
 */
export const Scroll = <Msg>(
  h: Look<Msg>,
  { sheet = false }: { readonly sheet?: boolean | undefined } = {}
) => {
  const { insets, os, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return h.scroll
    .props({
      alwaysBounceVertical: true,
      contentInsetAdjustmentBehavior: sheet ? "never" : "automatic",
      keyboardShouldPersistTaps: "handled",
    })
    .style({ backgroundColor: color.background, flex: 1 })
    .contentContainerStyle({
      paddingBottom: sheet ? insets.bottom + 24 : space.xxl + floatingCover(),
      paddingHorizontal: space.screen,
      // Android draws under the clock, and nothing makes room for it.
      paddingTop: sheet || os === "ios" ? 0 : insets.top,
    });
};
