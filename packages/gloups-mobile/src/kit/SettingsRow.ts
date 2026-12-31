import { Pressable } from "@effect/ui-native/kit/Pressable";
import type * as Native from "@effect/ui-native/Native";
import * as Arr from "effect/Array";
import * as Predicate from "effect/Predicate";

import { Icon, type IconName } from "./Icon.ts";
import { Text } from "./Text.ts";
import { type Look, theme, type Tone } from "./theme.ts";

/** What ends a row that leads somewhere. */
export const Chevron = <Msg>(h: Look<Msg>) =>
  Icon({
    color: theme(h.reads.app.scheme).color.inkTertiary,
    name: "chevron",
    size: 14,
    weight: "bold",
  });

/**
 * A row as the system draws its settings: a white symbol on a coloured square, its name, then a
 * value or a control. The line under it starts at the name.
 */
export const SettingsRow = <Msg, R = never>(
  h: Look<Msg>,
  {
    busy = false,
    control,
    detail,
    disabled = false,
    hint,
    icon,
    label,
    last = false,
    onPress,
    spoken = label,
    tint = "accent",
    value,
  }: {
    readonly label: string;
    /** Without one, its square's room stays empty. */
    readonly icon?: IconName | undefined;
    readonly tint?: Tone | undefined;
    /** A second line under the name. */
    readonly detail?: string | undefined;
    readonly value?: string | undefined;
    /** What a screen reader says for its name, when the name is short. */
    readonly spoken?: string | undefined;
    /** What a screen reader adds of where it leads. */
    readonly hint?: string | undefined;
    readonly last?: boolean | undefined;
    readonly busy?: boolean | undefined;
    readonly disabled?: boolean | undefined;
    readonly onPress?: Msg | undefined;
    readonly control?: Native.NoTextInput<Msg, R>;
  }
) => {
  const { hairline, largeText, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  // Beside the name, or under it where it would leave the name no room.
  const said =
    value !== undefined && Text(h, "body", "inkSecondary").children(value);

  const row = (
    onPress === undefined
      ? h.view.prop("accessible", control === undefined)
      : Pressable(h, {
          element: h.view.forward((view) =>
            view.prop("accessibilityState", { busy, disabled })
          ),
          onPress: () => onPress,
          props: {
            disabled,
            pressedStyle: { backgroundColor: color.surface },
          },
        })
          .props({
            accessibilityHint: hint,
            accessibilityLabel: Arr.join(
              Arr.filter([spoken, detail, value], Predicate.isNotUndefined),
              ", "
            ),
            accessible: true,
            role: "button",
          })
          .style({ opacity: disabled && !busy ? 0.4 : 1 })
  ).style({
    alignItems: "center",
    flexDirection: "row",
    gap: space.md,
    paddingLeft: space.lg,
  });

  return row.key(label).children(
    icon === undefined
      ? h.view.style({ width: 30 })
      : h.view
          .style({
            alignItems: "center",
            backgroundColor: color[tint],
            borderCurve: "continuous",
            borderRadius: 7,
            height: 30,
            justifyContent: "center",
            width: 30,
          })
          .children(
            Icon({
              color: color.onPrimary,
              name: icon,
              size: 17,
              solid: true,
              weight: "semibold",
            })
          ),
    h.view
      .style({
        alignItems: "center",
        alignSelf: "stretch",
        borderBottomColor: color.line,
        borderBottomWidth: last ? 0 : hairline,
        flex: 1,
        flexDirection: "row",
        gap: space.sm,
        minHeight: detail === undefined ? 52 : 60,
        paddingRight: space.lg,
        paddingVertical: detail === undefined ? 0 : 8,
      })
      .children(
        h.view
          .style({ flex: 1 })
          .children(
            Text(h, "body").children(label),
            detail !== undefined &&
              Text(h, "caption", "inkSecondary").children(detail),
            largeText && said
          ),
        !largeText &&
          said &&
          said.style({ flexShrink: 1, maxWidth: "60%", textAlign: "right" }),
        control
      )
  );
};
