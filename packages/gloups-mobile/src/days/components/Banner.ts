import type * as Native from "@effect/ui-native/Native";
import * as Arr from "effect/Array";

import { Icon, type IconName } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme, type Tone } from "#kit/theme";

/** The card of everything said between the title and the ring. */
export const bannerStyle = <Msg>(h: Look<Msg>): Native.ViewStyle => {
  const { color, radius, space } = theme(h.reads.app.scheme);

  return {
    alignItems: "center",
    backgroundColor: color.card,
    borderRadius: radius.card,
    flexDirection: "row",
    gap: space.md,
    marginHorizontal: space.screen,
    marginTop: space.md,
    paddingLeft: space.lg,
    paddingRight: space.sm,
    paddingVertical: space.md,
  };
};

/** A heading and a line about it, in a row. */
export const Lines = <Msg>(
  h: Look<Msg>,
  { body, title }: { readonly title: string; readonly body: string }
) =>
  h.view
    .style({ flex: 1, gap: 1 })
    .children(
      Text(h, "label").children(title),
      Text(h, "caption", "inkSecondary").children(body)
    );

interface Action<Msg> {
  /** Its own among the taps of the component that draws it. */
  readonly id: string;
  readonly label: string;
  /** What a screen reader says, where the label alone says too little. */
  readonly spoken?: string;
  readonly tone?: Tone;
  readonly onPress: Msg;
}

const Act = <Msg>(
  h: Look<Msg>,
  { id, label, onPress, spoken = label, tone = "accentText" }: Action<Msg>
) =>
  Tap(h, { id, onPress })
    .key(id)
    .prop("accessibilityLabel", spoken)
    .style({
      justifyContent: "center",
      minHeight: 44,
      paddingHorizontal: theme(h.reads.app.scheme).space.sm,
    })
    .children(Text(h, "meta", tone).children(label));

/** Something the person should know of their day, and what they can do of it. */
export const Banner = <Msg>(
  h: Look<Msg>,
  {
    actions = [],
    icon,
    ...said
  }: {
    readonly icon: IconName;
    readonly title: string;
    readonly body: string;
    readonly actions?: readonly Action<Msg>[];
  }
) =>
  h.view.style(bannerStyle(h)).children(
    Icon({
      color: theme(h.reads.app.scheme).color.inkSecondary,
      name: icon,
      size: 20,
    }),
    Lines(h, said),
    Arr.map(actions, (action) => Act(h, action))
  );
