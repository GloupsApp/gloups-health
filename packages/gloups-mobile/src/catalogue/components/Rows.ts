// The grouped lists of the products' pages.
import type * as Native from "@effect/ui-native/Native";

import { Tap, type TapOptions } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

/** The card a page's rows and blocks sit on. */
export const Card = <Msg>(h: Look<Msg>) => {
  const { color, radius } = theme(h.reads.app.scheme);

  return h.view.style({
    backgroundColor: color.card,
    borderCurve: "continuous",
    borderRadius: radius.card,
    overflow: "hidden",
  });
};

/**
 * A row of a list, pressed whole: what it starts with, a name over a line about
 * it, and what it ends with. The hairline starts past the first, as in a list
 * of iOS.
 */
export const Row = <Msg, R = never, RR = never>(
  h: Look<Msg>,
  {
    caption,
    end,
    last,
    lead,
    lines,
    minHeight = 56,
    title,
    ...tap
  }: Pick<TapOptions<Msg>, "dim" | "disabled" | "id" | "onPress"> & {
    readonly lead: Native.NoTextInput<Msg, R>;
    readonly title: string;
    /** How many lines the title may take. As many as it needs without it. */
    readonly lines?: number | undefined;
    readonly caption: string;
    readonly end: Native.NoTextInput<Msg, RR>;
    readonly last: boolean;
    readonly minHeight?: number | undefined;
  }
) => {
  const { hairline, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return Tap(h, tap)
    .style({
      alignItems: "center",
      flexDirection: "row",
      gap: space.md,
      paddingLeft: space.lg,
    })
    .children(
      lead,
      h.view
        .style({
          alignItems: "center",
          borderBottomColor: color.line,
          borderBottomWidth: last ? 0 : hairline,
          flex: 1,
          flexDirection: "row",
          gap: space.md,
          minHeight,
          paddingRight: space.lg,
          paddingVertical: 10,
        })
        .children(
          h.view
            .style({ flex: 1, gap: 1 })
            .children(
              Text(h, "body").prop("numberOfLines", lines).children(title),
              Text(h, "caption", "inkSecondary").children(caption)
            ),
          end
        )
    );
};
