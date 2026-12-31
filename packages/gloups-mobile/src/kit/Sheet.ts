import type * as Native from "@effect/ui-native/Native";

import type { Surroundings } from "#ambient/components/Ambient";
import { t } from "#i18n/index";

import { Glass } from "./Glass.ts";
import { Icon } from "./Icon.ts";
import { OkButton } from "./OkButton.ts";
import { Tap, type TapOptions } from "./Tap.ts";
import { Text } from "./Text.ts";
import { type Look, theme } from "./theme.ts";
import { LARGEST_IN_BAR } from "./typography.ts";

const TARGET = 44;

/**
 * The gap above a sheet's first row. iOS puts the sheet below the clock and
 * still reports the notch, so its inset would leave an empty band. Elsewhere
 * the sheet fills the window, and the inset is real.
 */
export const sheetTop = ({ insets, os }: Surroundings): number =>
  os === "ios" ? 14 : insets.top + 12;

/**
 * A page shown as a sheet, under its top row: a close button on the left, the
 * title in the middle, then whatever is on the right. With `done`, for a sheet
 * that saves as it goes, its one way out is the OK on the right.
 */
export const Sheet = <Msg, R = never, RR = never>(
  h: Look<Msg>,
  {
    children,
    done = false,
    onClose,
    right,
    title,
  }: {
    readonly onClose: TapOptions<Msg>["onPress"];
    readonly title?: string | undefined;
    readonly right?: Native.NoTextInput<Msg, RR>;
    readonly done?: boolean | undefined;
    readonly children: Native.NoTextInput<Msg, R>;
  }
) => {
  const { app } = h.reads;
  const { color, space } = theme(app.scheme);
  const top = sheetTop(app);

  const close = Tap(h, { id: "close", onPress: onClose })
    .prop("accessibilityLabel", t(app.language, "common.close"))
    .children(
      Glass(h, { fallback: color.surface, interactive: true })
        .style({
          alignItems: "center",
          borderRadius: TARGET / 2,
          height: TARGET,
          justifyContent: "center",
          width: TARGET,
        })
        .children(
          Icon({ color: color.ink, name: "close", size: 17, weight: "bold" })
        )
    );

  return h.view.style({ backgroundColor: color.background, flex: 1 }).children(
    h.view
      .style({
        alignItems: "center",
        flexDirection: "row",
        justifyContent: "space-between",
        minHeight: top + TARGET,
        paddingHorizontal: space.lg,
        paddingTop: top,
      })
      .children(
        title !== undefined &&
          Text(h, "bodyStrong")
            .props({
              maxFontSizeMultiplier: LARGEST_IN_BAR,
              numberOfLines: 1,
              role: "heading",
            })
            .style({
              bottom: 11,
              left: 72,
              position: "absolute",
              right: 72,
              textAlign: "center",
            })
            .children(title),
        done ? h.view : close,
        done ? OkButton(h, { compact: true, onPress: onClose }) : right
      ),
    children
  );
};
