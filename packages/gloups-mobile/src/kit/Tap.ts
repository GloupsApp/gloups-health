import * as Animation from "@effect/ui-native/kit/Animation";
import { Pressable, type Slop } from "@effect/ui-native/kit/Pressable";
import type * as Native from "@effect/ui-native/Native";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Predicate from "effect/Predicate";
import type * as View from "effect/ui/View";

import * as Haptics from "#native/services/Haptics";

import { spring } from "./motion.ts";
import type { Look } from "./theme.ts";

type OnPress<Msg> = View.Handler<Msg, Native.PressPayload>;

export interface TapOptions<Msg> {
  /** Its own among the taps of the component that draws it. */
  readonly id: string;
  readonly onPress: OnPress<Msg>;
  readonly onLongPress?: OnPress<Msg> | undefined;
  /** Lets the hand feel the press, for an action that matters. */
  readonly haptic?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  /**
   * Fades it while disabled, as every disabled control. `false` for a tap that
   * is only inert here, or that shows that it is busy.
   */
  readonly dim?: boolean | undefined;
  /** What a screen reader says of it, such as `selected`. */
  readonly state?: Native.ViewProps["accessibilityState"];
  /** How far outside it a touch may start. */
  readonly hitSlop?: Slop | undefined;
}

const GIVES = 0.97;

// A view has no services of its own, and a message for each press would draw
// the caller again.
const hand = ManagedRuntime.make(Haptics.layer);
const press = Haptics.Haptics.use(({ play }) => play("press"));

/**
 * Something to press, which gives under the finger. Neither the movement nor
 * the haptic sends a message, so a press draws nothing again. A screen reader
 * calls it a button and reads it as one, unless the caller says otherwise.
 */
export const Tap = <Msg>(
  h: Look<Msg>,
  {
    dim = true,
    disabled = false,
    haptic = false,
    hitSlop,
    id,
    onLongPress,
    onPress,
    state,
  }: TapOptions<Msg>
) => {
  const { app } = h.reads;
  const name = h.id("tap", id);
  const settle = spring(app, "settle");
  const scaleTo = (scale: number, transition: Animation.Transition) => () => {
    Animation.set(name, { transform: [{ scale }] }, transition);

    return undefined;
  };

  return Pressable(h, {
    // The first to wrap a view writes to it last: `Pressable` would replace
    // the whole state of a tap that is disabled.
    element: h.view.forward((view) =>
      view.prop("accessibilityState", { ...state, disabled })
    ),
    onLongPress,
    onPress: haptic
      ? (event) => {
          hand.runFork(press);

          return Predicate.isFunction(onPress) ? onPress(event) : onPress;
        }
      : onPress,
    onPressIn: scaleTo(GIVES, spring(app, "press")),
    onPressOut: scaleTo(1, settle),
    props: { disabled, hitSlop },
  })
    .props({ accessible: true, role: "button" })
    .style({ opacity: disabled && dim ? 0.4 : 1 })
    .pipe(
      Animation.named(name),
      Animation.style({ transform: [{ scale: 1 }] }, settle)
    );
};
