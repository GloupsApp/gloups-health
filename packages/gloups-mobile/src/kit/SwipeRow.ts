import * as Animation from "@effect/ui-native/kit/Animation";
import { type Gesture, Pan } from "@effect/ui-native/kit/Pan";
import * as Native from "@effect/ui-native/Native";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Schema from "effect/Schema";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";

import { Icon, IconName } from "./Icon.ts";
import { spring } from "./motion.ts";
import { Tap } from "./Tap.ts";
import { Text } from "./Text.ts";
import { theme, type Tone } from "./theme.ts";

const SwipeAction = Schema.Struct({
  name: Schema.String,
  /** What a screen reader says: the action and what it acts on. */
  accessibilityLabel: Schema.String,
  /** What it shows: a word, an icon, or both. */
  label: Schema.optional(Schema.String),
  icon: Schema.optional(IconName),
  /** `danger` takes something away. */
  fill: Schema.Literals(["surface", "inkSecondary", "danger"]),
});

const INK = {
  danger: "onDanger",
  inkSecondary: "onPrimary",
  surface: "inkOnSurface",
} as const satisfies Record<string, Tone>;

const Message = UiSchema.TaggedEnum({
  Measured: { width: Schema.Finite },
  Opened: {},
  Closed: {},
  Picked: { name: Schema.String },
});

export const SwipeRowEvents = UiSchema.TaggedEnum({
  Picked: { name: Schema.String },
});

/** The row follows the finger at half its speed. */
const FRICTION = 2;
/** How far the row goes before it opens or closes by itself. */
const THRESHOLD = 40;
/** A flick counts for where it would have gone, in milliseconds. */
const TOSS = 50;

/**
 * A row that slides to the left to show what can be done with it. The row
 * itself goes in the `row` slot, over an opaque background. A swipe is out of
 * reach of a screen reader: give the row the same actions as
 * `accessibilityActions`.
 */
export const SwipeRow = Native.component({
  name: "SwipeRow",
  props: Schema.Struct({ actions: Schema.Array(SwipeAction) }),
  model: Schema.Struct({ open: Schema.Boolean, width: Schema.Finite }),
  message: Message,
  events: SwipeRowEvents,
  slots: ["row"],
  reads: { app: Ambient },
}).make({
  init: () => ({ open: false, width: 0 }),
  update: {
    Closed: ($) => $.evolve({ open: false }),
    Measured: ($, { width }) => $.evolve({ width }),
    Opened: ($) => $.evolve({ open: true }),
    Picked: ($, { name }) =>
      $.evolve({ open: false }).emit(SwipeRowEvents.Picked({ name })),
  },
  view: (h, { open, width }) => {
    const { color, space } = theme(h.reads.app.scheme);
    const name = h.id("row");
    const settle = spring(h.reads.app, "settle");
    const rest = (isOpen: boolean) => ({
      transform: [{ translateX: isOpen ? -width : 0 }],
    });
    const at = (dx: number) =>
      Num.clamp((open ? -width : 0) + dx / FRICTION, {
        maximum: 0,
        minimum: -width,
      });

    const release = ({ dx, vx }: Gesture) => {
      const thrown = at(dx + vx * TOSS);
      const opens = open ? thrown <= THRESHOLD - width : thrown < -THRESHOLD;
      Animation.set(name, rest(opens), settle);

      return opens === open
        ? undefined
        : opens
          ? Message.Opened()
          : Message.Closed();
    };

    const sliding = Pan(h, {
      onCancel: () => {
        Animation.set(name, rest(open), settle);

        return undefined;
      },
      onEnd: release,
      onMove: ({ dx }) => {
        Animation.set(name, { transform: [{ translateX: at(dx) }] });

        return undefined;
      },
      props: { axis: "x" },
    })
      // Open, it takes the touches meant for the row: a tap only closes it.
      .style({ pointerEvents: open ? "box-only" : "auto" })
      .pipe(Animation.named(name), Animation.style(rest(open), settle))
      .children(h.slots.row);

    return h.view.style({ overflow: "hidden" }).children(
      h.view
        .props({
          accessibilityElementsHidden: !open,
          importantForAccessibility: open ? "auto" : "no-hide-descendants",
        })
        .style({
          bottom: 0,
          flexDirection: "row",
          position: "absolute",
          right: 0,
          top: 0,
        })
        .on("layout", ({ layout }) => Message.Measured({ width: layout.width }))
        .children(
          Arr.map(h.props.actions, (action) =>
            Tap(h, {
              id: action.name,
              onPress: Message.Picked({ name: action.name }),
            })
              .key(action.name)
              .prop("accessibilityLabel", action.accessibilityLabel)
              .style({
                alignItems: "center",
                backgroundColor: color[action.fill],
                flexDirection: "row",
                gap: space.xs,
                justifyContent: "center",
                minWidth: 88,
                paddingHorizontal: space.md,
              })
              .children(
                action.icon !== undefined &&
                  Icon({
                    color: color[INK[action.fill]],
                    name: action.icon,
                    size: action.label === undefined ? 18 : 15,
                  }),
                action.label !== undefined &&
                  Text(h, "meta", INK[action.fill]).children(action.label)
              )
          )
        ),
      open ? sliding.on("press", Message.Closed()) : sliding
    );
  },
});
