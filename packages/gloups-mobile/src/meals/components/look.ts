import { Glass } from "#kit/Glass";
import { Icon } from "#kit/Icon";
import { Tap, type TapOptions } from "#kit/Tap";
import { Heading, Text } from "#kit/Text";
import { type Look, theme, type Tone } from "#kit/theme";

/** A white group with round corners, which cuts what its rows draw outside. */
export const Card = <Msg>(h: Look<Msg>) => {
  const { color, radius } = theme(h.reads.app.scheme);

  return h.view.style({
    backgroundColor: color.card,
    borderCurve: "continuous",
    borderRadius: radius.card,
    overflow: "hidden",
  });
};

/** The hairline above a row, for every row but the first. */
export const rule = <Msg>(h: Look<Msg>, divider: boolean) => {
  const { hairline, scheme } = h.reads.app;

  return {
    borderTopColor: theme(scheme).color.line,
    borderTopWidth: divider ? hairline : 0,
  };
};

/** A round mark, such as the one of a macro. */
export const Dot = <Msg>(h: Look<Msg>, tone: Tone) =>
  h.view.style({
    backgroundColor: theme(h.reads.app.scheme).color[tone],
    borderRadius: 999,
    height: 7,
    width: 7,
  });

/** A small answer to a question of the plate, reached from 44 points. */
export const Answer = <Msg>(
  h: Look<Msg>,
  {
    label,
    says,
    tone,
    ...tap
  }: Pick<TapOptions<Msg>, "id" | "onPress"> & {
    readonly says: string;
    /** What a screen reader says of it. */
    readonly label: string;
    readonly tone: Tone;
  }
) => {
  const { color, radius } = theme(h.reads.app.scheme);

  return Tap(h, { ...tap, hitSlop: 6 })
    .prop("accessibilityLabel", label)
    .style({
      backgroundColor: color.surface,
      borderRadius: radius.pill,
      justifyContent: "center",
      minHeight: 32,
      paddingHorizontal: 12,
    })
    .children(Text(h, "meta", tone).children(says));
};

/** The top of a sheet drawn in the page: a way out, and its title. */
export const SheetTitle = <Msg>(
  h: Look<Msg>,
  {
    cancel,
    label = cancel,
    onCancel,
    title,
  }: {
    readonly title: string;
    readonly cancel: string;
    /** What a screen reader says of the way out, when it can say more. */
    readonly label?: string;
    readonly onCancel: Msg;
  }
) =>
  h.view
    .style({ alignItems: "center", flexDirection: "row", minHeight: 44 })
    .children(
      Heading(h, "bodyStrong")
        .style({
          left: 0,
          position: "absolute",
          right: 0,
          textAlign: "center",
        })
        .children(title),
      Tap(h, { hitSlop: 8, id: "cancel", onPress: onCancel })
        .prop("accessibilityLabel", label)
        .style({ justifyContent: "center", minHeight: 44 })
        .children(Text(h, "body", "accentText").children(cancel))
    );

/** A round control over a camera or a photo, or with `label` a longer one. */
export const OverPicture = <Msg>(
  h: Look<Msg>,
  {
    icon,
    label,
    says,
    style = "label",
    ...tap
  }: Pick<TapOptions<Msg>, "id" | "onPress"> & {
    readonly icon: Pick<Parameters<typeof Icon>[0], "name" | "size" | "weight">;
    /** What a screen reader says of it. */
    readonly label: string;
    readonly says?: string;
    readonly style?: "label" | "meta";
  }
) => {
  const { overlay, space } = theme(h.reads.app.scheme);

  return Tap(h, tap)
    .prop("accessibilityLabel", label)
    .children(
      Glass(h, { dark: true, interactive: true })
        .style({
          alignItems: "center",
          borderRadius: 22,
          flexDirection: "row",
          gap: 6,
          justifyContent: "center",
          minHeight: 44,
          ...(says === undefined
            ? { width: 44 }
            : { paddingHorizontal: space.lg }),
        })
        .children(
          Icon({ ...icon, color: overlay.onGlass }),
          says !== undefined &&
            Text(h, style).style({ color: overlay.onGlass }).children(says)
        )
    );
};

/** Fills the view around it. */
export const FILL = {
  bottom: 0,
  left: 0,
  position: "absolute",
  right: 0,
  top: 0,
} as const;
