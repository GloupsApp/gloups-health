import type * as Native from "@effect/ui-native/Native";

import { formatCalories } from "#format/format";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

/** The picture a row starts with. */
export const PICTURE = { radius: 10, size: 44 };

/** Where a hairline between two rows starts: past the picture, as in an iOS list. */
export const ROW_INSET = 72;

/** What a press does: `plus` adds the meal as it is, `chevron` opens it. */
const SIGNS = {
  chevron: { size: 13, tone: "inkTertiary" },
  plus: { size: 15, tone: "accentText" },
} as const;

/**
 * A meal as a row of a grouped list, eaten or not: a picture, its name over a
 * line about it, and its calories. The card around the rows and the hairlines
 * between them belong to the list.
 */
export const MealRow = <Msg, R = never>(
  h: Look<Msg>,
  {
    caption,
    disabled = false,
    id,
    kcal,
    label,
    lines,
    mark,
    hint,
    onPress,
    picture,
    sign,
    title,
  }: {
    /** Its own among the taps of the component that draws it. */
    readonly id: string;
    /** What a screen reader says of the whole row. */
    readonly label: string;
    readonly hint?: string | undefined;
    /** A row without it is only to be read. It is inert and keeps its colours. */
    readonly onPress?: Msg | undefined;
    /** It cannot be pressed for now, and fades to say so. */
    readonly disabled?: boolean | undefined;
    readonly sign: keyof typeof SIGNS;
    readonly picture: Native.NoTextInput<Msg, R>;
    readonly title: string;
    /** What follows the title. */
    readonly mark?: Native.NoTextInput<Msg>;
    readonly caption: string;
    /** How many lines the caption may take. */
    readonly lines: number;
    /** Null while it is worked out, undefined once nothing will come. */
    readonly kcal: number | null | undefined;
  }
) => {
  const { language, largeText, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const pressable = onPress !== undefined && !disabled;
  const { size, tone } = SIGNS[sign];
  // After the name, or under it where it would leave the name no room.
  const figure =
    kcal !== undefined &&
    Text(h, "body", "inkSecondary")
      .style({ fontSize: 15 })
      .children(kcal === null ? "..." : formatCalories(kcal, language));

  return Tap(h, {
    dim: onPress !== undefined,
    disabled: !pressable,
    id,
    onPress: () => onPress,
  })
    .props({
      accessibilityHint: pressable ? hint : undefined,
      accessibilityLabel: label,
    })
    .style({
      alignItems: "center",
      backgroundColor: color.card,
      flexDirection: "row",
      gap: 12,
      minHeight: 64,
      paddingLeft: space.lg,
      paddingRight: space.md,
      paddingVertical: 10,
    })
    .children(
      picture,
      h.view.style({ flex: 1, gap: 1 }).children(
        h.view
          .style({ alignItems: "center", flexDirection: "row", gap: 6 })
          .children(
            Text(h, "bodyStrong")
              .prop("numberOfLines", largeText ? undefined : 2)
              .style({ flexShrink: 1 })
              .children(title),
            mark
          ),
        Text(h, "caption", "inkSecondary")
          .prop("numberOfLines", largeText ? undefined : lines)
          .children(caption),
        largeText && figure
      ),
      !largeText && figure,
      pressable &&
        Icon({ color: color[tone], name: sign, size, weight: "bold" })
    );
};
