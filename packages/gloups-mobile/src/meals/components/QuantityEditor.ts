import * as Native from "@effect/ui-native/Native";
import {
  PICKABLE_UNITS,
  quantityInUnit,
  quantityStep,
  unitName,
} from "@gloups/domain/rules/units";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Schema from "effect/Schema";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { t } from "#i18n/index";
import { Icon } from "#kit/Icon";
import { makeRoom } from "#kit/motion";
import { NumberField } from "#kit/NumberField";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { theme } from "#kit/theme";

const Message = UiSchema.TaggedEnum({
  ChangedQuantity: { quantity: Schema.Finite },
  PressedStep: { direction: Schema.Literals([1, -1]) },
  PressedUnit: {},
  PickedUnit: { unit: Schema.String },
});

export const QuantityEditorEvents = UiSchema.TaggedEnum({
  Changed: {
    quantity: Schema.Finite,
    /** Only when the same portion is said in other words. */
    unit: Schema.optional(Schema.String),
  },
});

/**
 * How much of a food was eaten. The stepper covers the common nudge, the field
 * the exact figure, and the unit says the same portion in other words: 30 g of
 * chocolate is 3 squares, and the calories do not move. Arithmetic and not an
 * analysis: moving a portion costs nothing.
 */
export const QuantityEditor = Native.component({
  name: "QuantityEditor",
  props: Schema.Struct({
    quantity: Schema.Finite,
    unit: Schema.String,
    /** What that portion weighs, so another unit can say the same plate. */
    grams: Schema.NullOr(Schema.Finite),
  }),
  model: Schema.Struct({ picking: Schema.Boolean }),
  message: Message,
  events: QuantityEditorEvents,
  reads: { app: Ambient },
}).make({
  init: () => ({ picking: false }),
  update: {
    ChangedQuantity: ($, { quantity }) =>
      $.emit(QuantityEditorEvents.Changed({ quantity })),
    PickedUnit: ($, { unit }) => {
      const closed = $.evolve({ picking: false }).viewTransition(
        makeRoom($.reads.app)
      );

      // Grams of a piece are its weight, not the number one.
      return unit === $.props.unit
        ? closed
        : closed.emit(
            QuantityEditorEvents.Changed({
              quantity: quantityInUnit($.props, unit),
              unit,
            })
          );
    },
    PressedStep: ($, { direction }) => {
      const { quantity, unit } = $.props;

      return $.emit(
        QuantityEditorEvents.Changed({
          quantity: quantityStep(quantity, unit, direction),
        })
      );
    },
    PressedUnit: ($) =>
      $.evolve({ picking: (picking) => !picking }).viewTransition(
        makeRoom($.reads.app)
      ),
  },
  view: (h, { picking }) => {
    const { hairline, language, scheme } = h.reads.app;
    const { color, font, radius, space } = theme(scheme);
    const { quantity, unit } = h.props;

    const step = (name: "minus" | "plus") =>
      Tap(h, {
        hitSlop: 5,
        id: name,
        onPress: Message.PressedStep({ direction: name === "plus" ? 1 : -1 }),
      })
        .prop(
          "accessibilityLabel",
          t(
            language,
            name === "plus"
              ? "logging.quantityEditor.more"
              : "logging.quantityEditor.less"
          )
        )
        .style({
          alignItems: "center",
          height: 34,
          justifyContent: "center",
          width: 48,
        })
        .children(Icon({ color: color.ink, name, size: 15, weight: "bold" }));

    const field = NumberField(h, {
      onEmit: {
        Changed: ({ value }) => Message.ChangedQuantity({ quantity: value }),
      },
      props: { value: Num.round(quantity, 1) },
      view: ({ input }) =>
        input(
          h.input
            .props({
              accessibilityLabel: t(
                language,
                "logging.quantityEditor.quantity"
              ),
              returnKeyType: "done",
            })
            .style({
              ...font.rounded,
              backgroundColor: color.surface,
              borderRadius: radius.tile,
              color: color.ink,
              fontSize: 17,
              fontWeight: "600",
              minHeight: 44,
              minWidth: 64,
              paddingHorizontal: 10,
              textAlign: "center",
            })
        ),
    });

    const unitButton = Tap(h, {
      id: "unit",
      onPress: Message.PressedUnit(),
      state: { expanded: picking },
    })
      .prop(
        "accessibilityLabel",
        t(language, "logging.quantityEditor.changeUnit")
      )
      .style({
        alignItems: "center",
        flexDirection: "row",
        gap: 4,
        minHeight: 44,
        paddingHorizontal: space.sm,
      })
      .children(
        Text(h, "label", "accentText").children(unitName(unit, language)),
        h.view
          .style({ transform: [{ rotate: picking ? "180deg" : "0deg" }] })
          .children(
            Icon({
              color: color.accentText,
              name: "chevronDown",
              size: 12,
              weight: "bold",
            })
          )
      );

    const units = h.view.style({ gap: space.sm }).children(
      h.view
        .prop("role", "radiogroup")
        .style({ flexDirection: "row", flexWrap: "wrap", gap: 6 })
        .children(
          Arr.map(PICKABLE_UNITS, (option) => {
            const isChosen = option === unit;

            return Tap(h, {
              hitSlop: 5,
              id: `unit:${option}`,
              onPress: Message.PickedUnit({ unit: option }),
              state: { checked: isChosen, selected: isChosen },
            })
              .key(option)
              .props({
                accessibilityLabel: unitName(option, language),
                role: "radio",
              })
              .style({
                backgroundColor: isChosen ? color.primaryFill : color.surface,
                borderRadius: radius.pill,
                justifyContent: "center",
                minHeight: 34,
                paddingHorizontal: space.md,
              })
              .children(
                Text(
                  h,
                  "meta",
                  isChosen ? "onPrimary" : "inkOnSurface"
                ).children(unitName(option, language))
              );
          })
        ),
      Text(h, "caption", "inkSecondary").children(
        t(language, "logging.quantityEditor.unitNote")
      )
    );

    return h.view.style({ gap: space.sm }).children(
      h.view
        .style({ alignItems: "center", flexDirection: "row", gap: space.sm })
        .children(
          field,
          unitButton,
          h.view.style({ flex: 1 }),
          // The system's stepper: one capsule, a hairline between its halves.
          h.view
            .style({
              alignItems: "center",
              backgroundColor: color.surface,
              borderCurve: "continuous",
              borderRadius: 9,
              flexDirection: "row",
            })
            .children(
              step("minus"),
              h.view.style({
                backgroundColor: color.line,
                height: 18,
                width: hairline,
              }),
              step("plus")
            )
        ),
      picking && units
    );
  },
});
