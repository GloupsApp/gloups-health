import { KeyboardAvoidingView } from "@effect/ui-native/kit/KeyboardAvoidingView";
import type * as Native from "@effect/ui-native/Native";

import type { Look } from "./theme.ts";

/**
 * A page that ends where Android's keyboard begins, so that what scrolls in it
 * brings its field into sight. Android draws the keyboard over the app and makes
 * no room for it. A scroll view of iOS does, once told to by
 * `automaticallyAdjustKeyboardInsets`.
 */
export const AboveKeyboard = <Msg, R>(
  h: Look<Msg>,
  page: Native.ViewElement<Msg, R, Native.ViewEvents, "view">
) =>
  KeyboardAvoidingView(h, {
    props: { enabled: h.reads.app.os === "android" },
    view: ({ root }) => root(page),
  });
