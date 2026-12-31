import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

export const BUBBLE_RADIUS = 20;

/** Something said, in its bubble: by the coach, or by the person when `mine`. */
export const Said = <Msg>(
  h: Look<Msg>,
  { mine = false, text }: { readonly text: string; readonly mine?: boolean }
) => {
  const { color } = theme(h.reads.app.scheme);

  return h.view
    .style({
      backgroundColor: mine ? color.primaryFill : color.card,
      borderRadius: BUBBLE_RADIUS,
      flexShrink: 1,
      paddingHorizontal: 14,
      paddingVertical: 9,
    })
    .children(Text(h, "body", mine ? "onPrimary" : "ink").children(text));
};
