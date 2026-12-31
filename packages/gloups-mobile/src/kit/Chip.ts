import { Tap, type TapOptions } from "./Tap.ts";
import { Text } from "./Text.ts";
import { type Look, theme } from "./theme.ts";

/** One choice among a few, or one of several ticks when `multiple`. */
export const Chip = <Msg>(
  h: Look<Msg>,
  {
    id,
    label,
    multiple = false,
    on,
    onPress,
  }: Pick<TapOptions<Msg>, "id" | "onPress"> & {
    readonly label: string;
    readonly on: boolean;
    readonly multiple?: boolean | undefined;
  }
) => {
  const { color, radius } = theme(h.reads.app.scheme);

  return Tap(h, {
    hitSlop: 4,
    id,
    onPress,
    state: { checked: on, selected: on },
  })
    .props({
      accessibilityLabel: label,
      role: multiple ? "checkbox" : "radio",
    })
    .style({
      alignItems: "center",
      backgroundColor: on ? color.primaryFill : color.card,
      borderRadius: radius.pill,
      justifyContent: "center",
      minHeight: 36,
      paddingHorizontal: 14,
    })
    .children(
      Text(h, "label", on ? "onPrimary" : "ink")
        .prop("maxFontSizeMultiplier", 1.5)
        .children(label)
    );
};
