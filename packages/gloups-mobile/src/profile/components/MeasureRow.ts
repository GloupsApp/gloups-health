import { beside } from "#kit/beside";
import { NumberField } from "#kit/NumberField";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

/** A figure of the body: its name on the left, the figure typed on the right. */
export const MeasureRow = <Msg>(
  h: Look<Msg>,
  {
    first = false,
    id,
    label,
    minFieldWidth = 60,
    minHeight = 48,
    onChange,
    spoken,
    unit,
    value,
    wrong = false,
  }: {
    readonly id: string;
    readonly label: string;
    /** What a screen reader calls the field, its unit included. */
    readonly spoken: string;
    readonly value: number;
    readonly unit?: string | undefined;
    readonly wrong?: boolean | undefined;
    readonly first?: boolean | undefined;
    readonly minHeight?: number | undefined;
    readonly minFieldWidth?: number | undefined;
    readonly onChange: (value: number) => Msg;
  }
) => {
  const { hairline, largeText, scheme } = h.reads.app;
  const { fill, row } = beside(h);
  const { color, space, text } = theme(scheme);

  return h.view
    .key(id)
    .style({ paddingLeft: space.lg })
    .children(
      h.view
        .style({
          alignItems: "center",
          borderTopColor: color.line,
          borderTopWidth: first ? 0 : hairline,
          gap: space.sm,
          minHeight,
          paddingRight: space.lg,
          ...row,
          ...(largeText && { gap: 0, paddingTop: space.sm }),
        })
        .children(
          Text(h, "body").style(fill).children(label),
          h.view
            .style({
              alignItems: "center",
              flexDirection: "row",
              gap: space.xs,
            })
            .children(
              NumberField(h, {
                key: id,
                onEmit: { Changed: ({ value: typed }) => onChange(typed) },
                props: { value },
                view: ({ input }) =>
                  input(
                    h.input.prop("accessibilityLabel", spoken).style({
                      ...text.body,
                      color: wrong ? color.danger : color.ink,
                      minHeight: 44,
                      minWidth: minFieldWidth,
                      padding: 0,
                      textAlign: largeText ? "left" : "right",
                    })
                  ),
              }),
              unit !== undefined &&
                Text(h, "body", "inkSecondary").children(unit)
            )
        )
    );
};
