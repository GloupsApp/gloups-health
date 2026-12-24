// Apple's own button, in its own words: the store asks for this one.
import type * as Native from "@effect/ui-native/Native";

import { expoView } from "./Expo.ts";

const button = expoView<
  {
    /** `0` signs in, `2` signs up. */
    readonly buttonType: 0 | 2;
    /** `0` is white, `2` black. */
    readonly buttonStyle: 0 | 2;
    readonly cornerRadius: number;
  },
  { readonly buttonPress: object }
>("ExpoAppleAuthentication");

/**
 * Draw it only where `SignInSheets.appleAvailable` said yes: no other phone
 * has the view. It takes no colour and no size but those of its style.
 */
export const AppleButton = <Msg>(
  h: Native.H<Msg>,
  {
    dark,
    onPress,
    signsUp,
  }: {
    readonly dark: boolean;
    readonly signsUp: boolean;
    readonly onPress: Msg;
  }
) =>
  button(h)
    .props({
      buttonStyle: dark ? 0 : 2,
      buttonType: signsUp ? 2 : 0,
      cornerRadius: 25,
    })
    .style({ height: 50 })
    .on("buttonPress", () => onPress);
