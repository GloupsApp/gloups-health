import * as Arr from "effect/Array";

import { Tap } from "./Tap.ts";
import { Text } from "./Text.ts";
import { type Look, theme } from "./theme.ts";

/** The segmented control: a sunken track, with the chosen segment raised on it. */
export const Segmented = <Msg, const Value extends string | number | null>(
  h: Look<Msg>,
  {
    compact = false,
    disabled = false,
    id,
    onPick,
    options,
    role = "radio",
    value,
  }: {
    /** Its own among the controls of the component that draws it. */
    readonly id: string;
    readonly options: readonly {
      readonly value: Value;
      readonly label: string;
      readonly accessibilityLabel?: string | undefined;
    }[];
    readonly value: NoInfer<Value>;
    readonly onPick: (value: Value) => Msg;
    readonly disabled?: boolean | undefined;
    /** `tab` when it switches what a card shows, `radio` when it sets something. */
    readonly role?: "radio" | "tab" | undefined;
    /** The smaller one, in a card's header. */
    readonly compact?: boolean | undefined;
  }
) => {
  const { largeText, scheme } = h.reads.app;
  const { color, font, radius, space } = theme(scheme);
  // In large text the names take a line each, and are read whole.
  const isStacked = largeText && !compact;
  const round = isStacked ? radius.tile : radius.pill;
  const raised =
    scheme === "light" ? color.card : compact ? color.track : color.surface;

  return h.view
    .prop("role", role === "tab" ? "tablist" : "radiogroup")
    .style({
      backgroundColor: compact ? color.surface : color.track,
      borderCurve: "continuous",
      borderRadius: compact ? 9 : round,
      flexDirection: isStacked ? "column" : "row",
      padding: 2,
    })
    .children(
      Arr.map(options, (option) => {
        const active = option.value === value;
        const label = isStacked
          ? Text(h, "label").style({ textAlign: "center" })
          : Text(h, "label").props({
              adjustsFontSizeToFit: true,
              minimumFontScale: 0.85,
              numberOfLines: 1,
            });

        return Tap(h, {
          disabled,
          // A compact segment is 28 points, and is reached from 44.
          hitSlop: compact ? { bottom: 8, top: 8 } : { bottom: 4, top: 4 },
          id: `${id}:${option.value}`,
          onPress: () => onPick(option.value),
          state: {
            selected: active,
            ...(role === "radio" && { checked: active }),
          },
        })
          .key(String(option.value))
          .props({
            accessibilityLabel: option.accessibilityLabel ?? option.label,
            role,
          })
          .style({
            alignItems: "center",
            borderCurve: "continuous",
            borderRadius: compact ? 7 : round,
            ...(!isStacked && { flex: 1 }),
            justifyContent: "center",
            minHeight: isStacked ? 44 : compact ? 28 : 36,
            paddingHorizontal: space.sm,
            ...(active && {
              backgroundColor: raised,
              shadowColor: "#000000",
              shadowOffset: { height: 1, width: 0 },
              shadowOpacity: 0.12,
              shadowRadius: compact ? 4 : 3,
            }),
          })
          .children(
            compact
              ? label
                  .prop("maxFontSizeMultiplier", 1.3)
                  .style({
                    ...(active ? font.bodyHeavy : font.bodyBold),
                    color: active ? color.ink : color.inkOnSurface,
                  })
                  .children(option.label)
              : label.children(option.label)
          );
      })
    );
};
