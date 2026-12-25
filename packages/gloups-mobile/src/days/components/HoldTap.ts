import * as Animation from "@effect/ui-native/kit/Animation";
import { Pressable } from "@effect/ui-native/kit/Pressable";

import { spring } from "#kit/motion";
import type { Look } from "#kit/theme";

/** How long a finger stays before it is holding, in milliseconds. */
const HOLD_MS = 300;

/**
 * The kit's `Tap` for something to hold too: it also tells when the finger
 * lifts, and gives under it the same way.
 */
export const HoldTap = <Msg>(
  h: Look<Msg>,
  {
    id,
    onHold,
    onLift,
    onPress,
  }: {
    /** Its own among the taps of the component that draws it. */
    readonly id: string;
    readonly onHold: Msg;
    readonly onLift: Msg;
    readonly onPress: Msg;
  }
) => {
  const { app } = h.reads;
  const name = h.id("tap", id);

  return Pressable(h, {
    onLongPress: onHold,
    onPress,
    onPressIn: () => {
      Animation.set(
        name,
        { transform: [{ scale: 0.97 }] },
        spring(app, "press")
      );

      return undefined;
    },
    onPressOut: () => {
      Animation.set(name, { transform: [{ scale: 1 }] }, spring(app, "settle"));

      return onLift;
    },
    props: { delayLongPress: HOLD_MS },
  })
    .props({ accessible: true, role: "button" })
    .pipe(
      Animation.named(name),
      Animation.style({ transform: [{ scale: 1 }] }, spring(app, "settle"))
    );
};
