import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";

import { Icon, type IconName } from "./Icon.ts";
import { Tap, type TapOptions } from "./Tap.ts";
import { Text } from "./Text.ts";
import { type Look, theme, type Tone } from "./theme.ts";

type Variant = "primary" | "secondary" | "ghost" | "danger";

const INK: Readonly<Record<Variant, Tone>> = {
  danger: "danger",
  ghost: "accentText",
  primary: "onPrimary",
  secondary: "inkOnSurface",
};

const FILL: Readonly<Record<Variant, Tone | null>> = {
  danger: "surface",
  ghost: null,
  primary: "primaryFill",
  secondary: "surface",
};

const SIZES = {
  /** Sits in a row, and is reached from 44 points like every target. */
  compact: { height: 34, hitSlop: 5, icon: 15, padding: 14, text: "label" },
  /** Closes a screen or a sheet. */
  large: { height: 50, hitSlop: 0, icon: 19, padding: 20, text: "button" },
} as const;

/**
 * The one button, a capsule. While `loading` it keeps its label in place, says
 * that it is busy and refuses a second press.
 */
export const Button = <Msg>(
  h: Look<Msg>,
  {
    disabled = false,
    icon,
    label,
    loading = false,
    size = "large",
    variant = "primary",
    ...tap
  }: Pick<TapOptions<Msg>, "disabled" | "haptic" | "id" | "onPress"> & {
    readonly label: string;
    readonly variant?: Variant | undefined;
    readonly size?: keyof typeof SIZES | undefined;
    readonly icon?: IconName | undefined;
    readonly loading?: boolean | undefined;
  }
) => {
  const { color, radius, space } = theme(h.reads.app.scheme);
  const look = SIZES[size];
  const ink = color[INK[variant]];
  const fill = FILL[variant];
  const glyph =
    icon === undefined
      ? null
      : Icon({ color: ink, name: icon, size: look.icon, weight: "bold" });

  return Tap(h, {
    ...tap,
    dim: !loading,
    disabled: disabled || loading,
    hitSlop: look.hitSlop,
    state: { busy: loading },
  })
    .prop("accessibilityLabel", label)
    .style({
      alignItems: "center",
      backgroundColor: fill === null ? "transparent" : color[fill],
      borderRadius: radius.pill,
      flexDirection: "row",
      gap: space.sm,
      justifyContent: "center",
      minHeight: look.height,
      paddingHorizontal: look.padding,
    })
    .children(
      loading ? ActivityIndicator(h, { props: { color: ink } }) : glyph,
      Text(h, look.text, INK[variant])
        .prop("maxFontSizeMultiplier", 1.3)
        .style({ flexShrink: 1, textAlign: "center" })
        .children(label)
    );
};
