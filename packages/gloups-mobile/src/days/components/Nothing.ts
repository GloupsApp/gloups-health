import { GloupMark } from "#drawings/GloupMark";
import { Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

/** A page with nothing to show: the Gloup, a title, and what to do about it. */
export const Nothing = <Msg>(
  h: Look<Msg>,
  {
    body,
    enter = false,
    size,
    title,
    top,
  }: {
    readonly title: string;
    readonly body: string;
    /** Of the Gloup, which hops as it appears with `enter`. */
    readonly size: number;
    readonly enter?: boolean;
    /** The space above it. */
    readonly top: number;
  }
) => {
  const { space } = theme(h.reads.app.scheme);

  return h.view
    .style({
      alignItems: "center",
      gap: space.xs,
      paddingHorizontal: space.xxl,
      paddingTop: top,
    })
    .children(
      GloupMark(h, { props: { enter, size } }),
      Heading(h, "heading")
        .style({ marginTop: space.sm, textAlign: "center" })
        .children(title),
      Text(h, "body", "inkSecondary")
        .style({ fontSize: 15, lineHeight: 20, textAlign: "center" })
        .children(body)
    );
};
