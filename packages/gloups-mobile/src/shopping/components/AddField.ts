import * as Keyboard from "@effect/ui-native/kit/Keyboard";
import * as LayoutAnimation from "@effect/ui-native/kit/LayoutAnimation";
import * as Native from "@effect/ui-native/Native";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as Command from "effect/ui/Command";
import * as Renderer from "effect/ui/Renderer";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Icon } from "#kit/Icon";
import { coveredBelow } from "#kit/keyboard";
import { Tap } from "#kit/Tap";
import { theme } from "#kit/theme";

const Message = UiSchema.TaggedEnum({
  Typed: { text: Schema.String },
  Submitted: {},
  PressedShop: {},
  /** How much of the screen the keyboard covers, in points. */
  MovedKeyboard: { height: Schema.Finite },
});

export const AddFieldEvents = UiSchema.TaggedEnum({
  Added: { name: Schema.String },
  /** They are in the shop, and scan what they take. */
  Shopped: {},
});

const Input = Native.ref("input");

/** Shows the keyboard for whoever pressed the plus before typing anything. */
const Focus = Command.make("AddField.focus", {}, () =>
  Effect.gen(function* () {
    const refs = yield* Renderer.Refs;
    const host = yield* Native.Host;
    const input = yield* refs.lookup(Input);

    if (Option.isSome(input)) {
      host.focus(input.value);
    }
  })
);

/** The bar goes with the keyboard, on its own curve. */
const withKeyboard = LayoutAnimation.define("gloupsKeyboard", {
  duration: 250,
  update: { type: "keyboard" },
});

/** The longest name a line takes. */
const MOST = 80;

/**
 * Adds a line to the list. It keeps its own letters, so typing draws this bar
 * and not the list.
 */
export const AddField = Native.component({
  name: "AddField",
  props: Schema.Struct({
    /** Offers to scan what is on the list. */
    shops: Schema.Boolean,
  }),
  model: Schema.Struct({ keyboard: Schema.Finite, text: Schema.String }),
  message: Message,
  events: AddFieldEvents,
  reads: { app: Ambient },
}).make({
  init: () => ({ keyboard: 0, text: "" }),
  subscriptions: () => [
    Keyboard.onChange((keyboard) =>
      Message.MovedKeyboard({ height: keyboard?.height ?? 0 })
    ),
  ],
  update: {
    MovedKeyboard: ($, { height }) =>
      $.evolve({ keyboard: height }).viewTransition(
        $.reads.app.reduceMotion ? [] : [withKeyboard]
      ),
    PressedShop: ($) => $.emit(AddFieldEvents.Shopped()),
    Submitted: ($) => {
      const name = Str.trim($.model.text);

      return name === ""
        ? $.run(Focus.make({}).pipe(Command.asNoop))
        : $.evolve({ text: "" }).emit(AddFieldEvents.Added({ name }));
    },
    Typed: ($, { text }) => $.evolve({ text }),
  },
  view: (h, { keyboard, text }) => {
    const { hairline, language, scheme } = h.reads.app;
    const { color, font, radius, space } = theme(scheme);

    const field = h.input
      .ref(Input)
      .value(text)
      .placeholder(t(language, "planning.courses.add.placeholder"))
      .props({
        accessibilityLabel: t(language, "planning.courses.add.fieldA11y"),
        maxLength: MOST,
        placeholderTextColor: color.inkSecondary,
        returnKeyType: "done",
        submitBehavior: "submit",
      })
      // No line height: on iOS it pushes a single line off its centre.
      .style({
        ...font.body,
        color: color.ink,
        flex: 1,
        fontSize: 17,
        minHeight: 44,
        paddingVertical: 0,
      })
      .on("input", ({ value }) => Message.Typed({ text: value }))
      .on("submit", () => Message.Submitted());

    return h.view
      .style({
        alignItems: "center",
        backgroundColor: color.background,
        borderTopColor: color.line,
        borderTopWidth: hairline,
        flexDirection: "row",
        gap: space.sm,
        // The page is a sheet that ends where the screen does: what the
        // keyboard covers of one it covers of the other.
        paddingBottom: Math.max(
          coveredBelow({ app: h.reads.app, keyboard }) +
            (keyboard === 0 ? 0 : space.sm),
          space.md
        ),
        paddingHorizontal: space.screen,
        paddingTop: space.sm,
      })
      .children(
        h.view
          .style({
            alignItems: "center",
            backgroundColor: color.card,
            borderRadius: radius.pill,
            flex: 1,
            flexDirection: "row",
            minHeight: 44,
            paddingRight: space.lg,
          })
          .children(
            Tap(h, { id: "add", onPress: Message.Submitted() })
              .prop(
                "accessibilityLabel",
                t(language, "planning.courses.add.a11y")
              )
              .style({
                alignItems: "center",
                height: 44,
                justifyContent: "center",
                width: 44,
              })
              .children(
                Icon({
                  color: color.accentText,
                  name: "plus",
                  size: 18,
                  weight: "bold",
                })
              ),
            field
          ),
        h.props.shops &&
          Button(h, {
            icon: "barcode",
            id: "shop",
            label: t(language, "planning.courses.add.shop"),
            onPress: Message.PressedShop(),
            variant: "secondary",
          })
            .props({
              accessibilityHint: t(language, "planning.courses.add.shopHint"),
              accessibilityLabel: t(language, "planning.courses.add.shopA11y"),
            })
            .style({ minHeight: 44 })
      );
  },
});
