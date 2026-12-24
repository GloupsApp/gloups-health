import type * as Native from "@effect/ui-native/Native";

import { Heading } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { CoachButton } from "./CoachButton.ts";

/** The large title of a tab, then its buttons on the same row, the coach last. */
export const TabTitle = <Msg, R = never>(
  h: Look<Msg>,
  {
    button,
    title,
  }: {
    readonly title: string;
    /** One the tab has beside the coach. */
    readonly button?: Native.NoTextInput<Msg, R>;
  }
) =>
  h.view
    .style({
      alignItems: "center",
      flexDirection: "row",
      gap: theme(h.reads.app.scheme).space.sm,
    })
    .children(
      Heading(h, "title")
        .props({
          adjustsFontSizeToFit: true,
          minimumFontScale: 0.6,
          numberOfLines: 1,
        })
        .style({ flex: 1 })
        .children(title),
      button,
      CoachButton(h, { key: "title" })
    );
