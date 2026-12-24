import type * as Native from "@effect/ui-native/Native";

import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme, type Tone } from "#kit/theme";

/** A row of a grouped list: a hairline above it but for the first. */
export const lineStyle = <Msg>(
  h: Look<Msg>,
  { isFirst }: { readonly isFirst: boolean }
): Native.ViewStyle => {
  const { hairline, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return {
    borderTopColor: color.line,
    borderTopWidth: isFirst ? 0 : hairline,
    marginLeft: space.lg,
    paddingRight: space.lg,
  };
};

/**
 * A row to press, with an arrow: to another place, or, once `isOpen` is given,
 * to what it hides below.
 */
export const ArrowRow = <Msg>(
  h: Look<Msg>,
  {
    id,
    isOpen,
    label,
    onPress,
    tone,
  }: {
    readonly id: string;
    readonly label: string;
    readonly isOpen?: boolean;
    readonly tone?: Tone;
    readonly onPress: Msg;
  }
) => {
  const { color } = theme(h.reads.app.scheme);

  return Tap(h, {
    id,
    onPress,
    ...(isOpen !== undefined && { state: { expanded: isOpen } }),
  })
    .prop("accessibilityLabel", label)
    .style({
      alignItems: "center",
      flexDirection: "row",
      gap: 10,
      minHeight: 48,
      paddingVertical: 11,
    })
    .children(
      Text(h, "body", tone).style({ flex: 1 }).children(label),
      h.view
        .style({
          transform: [{ rotate: isOpen === true ? "90deg" : "0deg" }],
        })
        .children(
          Icon({
            color: color.inkTertiary,
            name: "chevron",
            size: 14,
            weight: "bold",
          })
        )
    );
};
