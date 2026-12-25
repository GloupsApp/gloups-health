import { KeyboardAvoidingView } from "@effect/ui-native/kit/KeyboardAvoidingView";
import { Modal } from "@effect/ui-native/kit/Modal";
import type * as Native from "@effect/ui-native/Native";
import * as Predicate from "effect/Predicate";
import type * as View from "effect/ui/View";

import { OkButton } from "./OkButton.ts";
import { Heading } from "./Text.ts";
import { type Look, theme } from "./theme.ts";

/** Between the sheet and the edges of the screen. */
const MARGIN = 8;

/**
 * A detached sheet that floats over the screen while it is drawn, as iOS shows
 * a sheet at its smallest height: `model.picking && BottomSheet(h, …)`. The OK,
 * the dimmed backdrop, Android's Back and VoiceOver's escape close it.
 */
export const BottomSheet = <Msg, R = never, RT = never>(
  h: Look<Msg>,
  {
    background,
    children,
    gap = 12,
    maxHeight = "90%",
    onClose,
    title,
  }: {
    readonly onClose: Msg;
    /** On the OK's row: words become a heading, a view is drawn as it is. */
    readonly title?: string | Native.NoTextInput<Msg, RT>;
    /** The card's colour. Give the page's when the sheet holds cards. */
    readonly background?: string | undefined;
    readonly maxHeight?: Native.Dimension | undefined;
    readonly gap?: number | undefined;
    readonly children: Native.NoTextInput<Msg, R>;
  }
) => {
  const { insets, scheme } = h.reads.app;
  const { color, overlay, radius, space } = theme(scheme);
  const close: View.Handler<Msg, unknown> = () => onClose;

  const grabber = h.view
    .style({
      alignItems: "center",
      left: 0,
      position: "absolute",
      right: 0,
      top: 5,
    })
    .children(
      h.view.style({
        backgroundColor: color.inkTertiary,
        borderRadius: radius.pill,
        height: 5,
        opacity: 0.35,
        width: 36,
      })
    );

  const card = h.view.style({ flex: 1, justifyContent: "flex-end" }).children(
    // It does not give under the finger, and a screen reader has the OK. It
    // goes under the card too, or the page shows bright around its corners.
    h.view
      .props({ importantForAccessibility: "no" })
      .style({
        backgroundColor: overlay.backdrop,
        bottom: 0,
        left: 0,
        position: "absolute",
        right: 0,
        top: 0,
      })
      .on("press", close),
    h.view
      .props({ accessibilityViewIsModal: true })
      .on("accessibilityEscape", close)
      .style({
        backgroundColor: background ?? color.card,
        borderCurve: "continuous",
        borderRadius: radius.sheet,
        gap,
        marginBottom: MARGIN,
        marginHorizontal: MARGIN,
        maxHeight,
        paddingBottom:
          Math.max(insets.bottom - MARGIN - space.md, 0) + space.md,
        paddingHorizontal: space.xl,
        paddingTop: space.sm,
        shadowColor: "#000000",
        shadowOffset: { height: 8, width: 0 },
        shadowOpacity: 0.18,
        shadowRadius: 24,
      })
      .children(
        grabber,
        h.view
          .style({
            alignItems: "center",
            flexDirection: "row",
            gap: space.md,
            marginTop: space.sm,
            minHeight: 44,
          })
          .children(
            h.view
              .style({ flex: 1 })
              .children(
                Predicate.isString(title)
                  ? Heading(h, "heading").children(title)
                  : title
              ),
            OkButton(h, { compact: true, onPress: close })
          ),
        children
      )
  );

  return Modal(h, {
    animationType: "slide",
    navigationBarTranslucent: true,
    onRequestClose: close,
    statusBarTranslucent: true,
    transparent: true,
  }).children(
    // One that holds a field would be under the keyboard.
    KeyboardAvoidingView(h, { view: ({ root }) => root(card) })
  );
};
