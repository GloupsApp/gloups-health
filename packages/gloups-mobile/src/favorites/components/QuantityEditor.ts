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
import { Icon, type IconName } from "#kit/Icon";
import { NumberField } from "#kit/NumberField";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

const Message = UiSchema.TaggedEnum({
  ToggledUnits: {},
  Typed: { quantity: Schema.Finite },
  PressedStep: { direction: Schema.Literals([1, -1]) },
  PickedUnit: { unit: Schema.String },
});
type Message = typeof Message.Type;

export const QuantityEditorEvents = UiSchema.TaggedEnum({
  /** A new unit says the same portion in other words. */
  Changed: { quantity: Schema.Finite, unit: Schema.String },
});

const Step = (
  h: Look<Message>,
  {
    direction,
    icon,
    label,
  }: {
    readonly direction: 1 | -1;
    readonly icon: IconName;
    readonly label: string;
  }
) =>
  Tap(h, {
    hitSlop: 5,
    id: icon,
    onPress: Message.PressedStep({ direction }),
  })
    .prop("accessibilityLabel", label)
    .style({
      alignItems: "center",
      height: 34,
      justifyContent: "center",
      width: 48,
    })
    .children(
      Icon({
        color: theme(h.reads.app.scheme).color.ink,
        name: icon,
        size: 15,
        weight: "bold",
      })
    );

const Units = (h: Look<Message>, unit: string) => {
  const { language, scheme } = h.reads.app;
  const { color, radius, space } = theme(scheme);

  return h.view.style({ gap: space.sm }).children(
    h.view.style({ flexDirection: "row", flexWrap: "wrap", gap: 6 }).children(
      Arr.map(PICKABLE_UNITS, (option) => {
        const isPicked = option === unit;

        return Tap(h, {
          hitSlop: 5,
          id: option,
          onPress: Message.PickedUnit({ unit: option }),
          state: { checked: isPicked, selected: isPicked },
        })
          .key(option)
          .prop("role", "radio")
          .style({
            backgroundColor: isPicked ? color.primaryFill : color.surface,
            borderRadius: radius.pill,
            justifyContent: "center",
            minHeight: 34,
            paddingHorizontal: space.md,
          })
          .children(
            Text(h, "meta", isPicked ? "onPrimary" : "inkOnSurface").children(
              unitName(option, language)
            )
          );
      })
    ),
    Text(h, "caption", "inkSecondary").children(
      t(language, "logging.quantityEditor.unitNote")
    )
  );
};

/**
 * How much of a food was eaten. The steps cover the common nudge, the field an
 * exact figure, and the unit says the same portion in other words: 30 g of
 * chocolate is 3 squares, and the calories stay.
 */
export const QuantityEditor = Native.component({
  name: "QuantityEditor",
  props: Schema.Struct({
    quantity: Schema.Finite,
    unit: Schema.String,
    /** What the portion weighs, so another unit can say the same plate. */
    grams: Schema.NullOr(Schema.Finite),
  }),
  model: Schema.Struct({ picking: Schema.Boolean }),
  message: Message,
  events: QuantityEditorEvents,
  reads: { app: Ambient },
}).make({
  init: () => ({ picking: false }),
  update: {
    PickedUnit: ($, { unit }) => {
      const picked = $.evolve({ picking: false });

      // Grams of a piece are its weight, not the number one.
      return unit === $.props.unit
        ? picked
        : picked.emit(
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
          unit,
        })
      );
    },
    ToggledUnits: ($) => $.evolve({ picking: (picking) => !picking }),
    Typed: ($, { quantity }) =>
      $.emit(QuantityEditorEvents.Changed({ quantity, unit: $.props.unit })),
  },
  view: (h, { picking }) => {
    const { hairline, language, scheme } = h.reads.app;
    const { color, font, radius, space } = theme(scheme);
    const { quantity, unit } = h.props;

    return h.view.style({ gap: space.sm }).children(
      h.view
        .style({ alignItems: "center", flexDirection: "row", gap: space.sm })
        .children(
          NumberField(h, {
            onEmit: {
              Changed: ({ value }) => Message.Typed({ quantity: value }),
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
                    backgroundColor: color.surface,
                    borderRadius: radius.tile,
                    minHeight: 44,
                    minWidth: 64,
                    paddingHorizontal: 10,
                    textAlign: "center",
                    ...font.rounded,
                    color: color.ink,
                    fontSize: 17,
                    fontWeight: "600",
                  })
              ),
          }),
          Tap(h, {
            id: "units",
            onPress: Message.ToggledUnits(),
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
                .style({
                  transform: [{ rotate: picking ? "180deg" : "0deg" }],
                })
                .children(
                  Icon({
                    color: color.accentText,
                    name: "chevronDown",
                    size: 12,
                    weight: "bold",
                  })
                )
            ),
          h.view.style({ flex: 1 }),
          h.view
            .style({
              alignItems: "center",
              backgroundColor: color.surface,
              borderCurve: "continuous",
              borderRadius: 9,
              flexDirection: "row",
            })
            .children(
              Step(h, {
                direction: -1,
                icon: "minus",
                label: t(language, "logging.quantityEditor.less"),
              }),
              h.view.style({
                backgroundColor: color.line,
                height: 18,
                width: hairline,
              }),
              Step(h, {
                direction: 1,
                icon: "plus",
                label: t(language, "logging.quantityEditor.more"),
              })
            )
        ),
      picking && Units(h, unit)
    );
  },
});
