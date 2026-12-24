import { Pressable } from "@effect/ui-native/kit/Pressable";
import * as Native from "@effect/ui-native/Native";
import { WeighIn } from "@gloups/domain/rules/body";
import type { Language } from "@gloups/domain/rules/language";
import * as Arr from "effect/Array";
import * as Schema from "effect/Schema";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import {
  formatFullReadingDay,
  formatKg,
  formatReadingDay,
} from "#format/progress-format";
import { t } from "#i18n/index";
import { BottomSheet } from "#kit/BottomSheet";
import { Button } from "#kit/Button";
import { NumberField } from "#kit/NumberField";
import { SwipeRow } from "#kit/SwipeRow";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { isPlausibleKg } from "../progress.ts";

const PREVIEW = 5;

const Message = UiSchema.TaggedEnum({
  ToggledAll: {},
  /** A reading was pressed, or asked to be put right at once. */
  Opened: { weight: WeighIn, correcting: Schema.Boolean },
  Closed: {},
  Typed: { kg: Schema.Finite },
  Saved: {},
  Removed: { weight: WeighIn },
});
type Message = typeof Message.Type;

export const WeighInsEvents = UiSchema.TaggedEnum({
  Corrected: { at: Schema.Int, kg: Schema.Finite },
  Removed: { weight: WeighIn },
});

const Picked = Schema.Struct({
  weight: WeighIn,
  correcting: Schema.Boolean,
  /** What it is corrected to. */
  kg: Schema.Finite,
});
type Picked = typeof Picked.Type;

/** A reading from Health is put right there, so its sheet only reads it. */
const titleOf = ({ correcting, weight }: Picked, language: Language) => {
  const date = formatFullReadingDay(weight.at, language);

  return correcting
    ? t(language, "home.progress.weighIns.correctTitle", { date })
    : t(language, "home.progress.weighIns.title", {
        date,
        kg: formatKg(weight.kg, language),
      });
};

const Row = (
  h: Look<Message>,
  { divider, weight }: { readonly weight: WeighIn; readonly divider: boolean }
) => {
  const { hairline, language, scheme } = h.reads.app;
  const { color, radius, space } = theme(scheme);
  const isManual = weight.source === "manual";
  const correct = t(language, "home.progress.weighIns.correct");
  const remove = t(language, "common.delete");

  const act = (name: string): Message =>
    name === "delete"
      ? Message.Removed({ weight })
      : Message.Opened({ correcting: true, weight });

  const row = Pressable(h, {
    onPress: Message.Opened({ correcting: false, weight }),
    props: { pressedStyle: { backgroundColor: color.surface } },
  })
    .on("accessibilityAction", ({ actionName }) => act(actionName))
    .props({
      accessibilityActions: isManual
        ? [
            { label: correct, name: "correct" },
            { label: remove, name: "delete" },
          ]
        : [],
      accessibilityLabel: t(
        language,
        isManual
          ? "home.progress.weighIns.rowLabel"
          : "home.progress.weighIns.rowLabelHealth",
        {
          date: formatFullReadingDay(weight.at, language),
          kg: formatKg(weight.kg, language),
        }
      ),
      accessible: true,
      role: "button",
    })
    .style({ backgroundColor: color.card, paddingLeft: space.lg })
    .children(
      h.view
        .style({
          alignItems: "center",
          borderBottomColor: color.line,
          borderBottomWidth: divider ? hairline : 0,
          flexDirection: "row",
          gap: space.sm,
          minHeight: 46,
          paddingRight: space.lg,
        })
        .children(
          Text(h, "body")
            .style({ flex: 1 })
            .children(formatReadingDay(weight.at, language)),
          !isManual &&
            h.view
              .style({
                backgroundColor: color.surface,
                borderRadius: radius.pill,
                paddingHorizontal: 7,
                paddingVertical: 2,
              })
              .children(
                Text(h, "meta", "inkSecondary")
                  .style({ fontSize: 11, lineHeight: 14 })
                  .children(t(language, "home.progress.weighIns.healthBadge"))
              ),
          Text(h, "bodyStrong").children(
            `${formatKg(weight.kg, language)}\u00A0kg`
          )
        )
    );

  return isManual
    ? SwipeRow(h, {
        key: String(weight.at),
        onEmit: { Picked: ({ name }) => act(name) },
        props: {
          actions: [
            {
              accessibilityLabel: correct,
              fill: "inkSecondary",
              label: correct,
              name: "correct",
            },
            {
              accessibilityLabel: remove,
              fill: "danger",
              label: remove,
              name: "delete",
            },
          ],
        },
        slots: { row },
      })
    : row.key(String(weight.at));
};

/** What can be done with one reading: its actions, the correction, or why Health keeps it. */
const Actions = (h: Look<Message>, { correcting, kg, weight }: Picked) => {
  const { language, scheme } = h.reads.app;
  const { color, font, radius, space } = theme(scheme);

  if (weight.source === "health") {
    return Text(h, "body", "inkSecondary").children(
      t(language, "home.progress.weighIns.healthSheet")
    );
  }

  if (!correcting) {
    return [
      Button(h, {
        id: "correct",
        label: t(language, "home.progress.weighIns.correct"),
        onPress: Message.Opened({ correcting: true, weight }),
        variant: "secondary",
      }),
      Button(h, {
        icon: "trash",
        id: "delete",
        label: t(language, "common.delete"),
        onPress: Message.Removed({ weight }),
        variant: "danger",
      }),
    ];
  }

  return [
    h.view
      .style({ alignItems: "center", flexDirection: "row", gap: space.sm })
      .children(
        NumberField(h, {
          onEmit: { Changed: ({ value }) => Message.Typed({ kg: value }) },
          props: { value: kg },
          view: ({ input }) =>
            input(
              h.input
                .prop(
                  "accessibilityLabel",
                  t(language, "home.progress.weighIn.kgLabel")
                )
                .style({
                  backgroundColor: color.surface,
                  borderRadius: radius.tile,
                  flex: 1,
                  minHeight: 46,
                  paddingHorizontal: 14,
                  ...font.bodyHeavy,
                  color: color.ink,
                  fontSize: 17,
                })
            ),
        }),
        Text(h, "meta", "inkTertiary").children("kg")
      ),
    Button(h, {
      disabled: !isPlausibleKg(kg) || kg === weight.kg,
      id: "save",
      label: t(language, "common.save"),
      onPress: Message.Saved(),
    }),
  ];
};

/**
 * The readings behind the curve, newest first, as rows of the group that holds
 * them. The ones typed here can be put right or taken off, by whoever draws it:
 * the group can close before that is done.
 */
export const WeighIns = Native.component({
  name: "WeighIns",
  props: Schema.Struct({ weighIns: Schema.Array(WeighIn) }),
  model: Schema.Struct({
    all: Schema.Boolean,
    picked: Schema.NullOr(Picked),
  }),
  message: Message,
  events: WeighInsEvents,
  reads: { app: Ambient },
}).make({
  init: () => ({ all: false, picked: null }),
  update: {
    Closed: ($) => $.evolve({ picked: null }),
    Opened: ($, { correcting, weight }) =>
      $.evolve({ picked: () => ({ correcting, kg: weight.kg, weight }) }),
    Removed: ($, { weight }) =>
      $.evolve({ picked: null }).emit(WeighInsEvents.Removed({ weight })),
    Saved: ($) => {
      const { picked } = $.model;

      return picked === null
        ? $.model
        : $.evolve({ picked: null }).emit(
            WeighInsEvents.Corrected({ at: picked.weight.at, kg: picked.kg })
          );
    },
    ToggledAll: ($) => $.evolve({ all: (all) => !all }),
    Typed: ($, { kg }) =>
      $.evolve({ picked: (picked) => picked && { ...picked, kg } }),
  },
  view: (h, { all, picked }) => {
    const { language, scheme } = h.reads.app;
    const { color, space } = theme(scheme);
    const { weighIns } = h.props;
    const shown = all ? weighIns : Arr.take(weighIns, PREVIEW);
    const hasMore = weighIns.length > PREVIEW;
    const hasHealth = Arr.some(weighIns, ({ source }) => source === "health");

    return h.view.children(
      Arr.map(shown, (weight, index) =>
        Row(h, {
          divider: hasMore || hasHealth || index < shown.length - 1,
          weight,
        })
      ),
      hasMore &&
        Pressable(h, {
          onPress: Message.ToggledAll(),
          props: { pressedStyle: { backgroundColor: color.surface } },
        })
          .props({
            accessibilityLabel: all
              ? t(language, "home.progress.weighIns.seeFewer")
              : t(language, "home.progress.weighIns.seeAllCount", {
                  n: weighIns.length,
                }),
            accessibilityState: { expanded: all },
            accessible: true,
            role: "button",
          })
          .style({
            justifyContent: "center",
            minHeight: 44,
            paddingHorizontal: space.lg,
          })
          .children(
            Text(h, "body", "accentText").children(
              all
                ? t(language, "home.progress.weighIns.less")
                : t(language, "home.progress.weighIns.all")
            )
          ),
      hasHealth &&
        Text(h, "caption", "inkSecondary")
          .style({ paddingHorizontal: space.lg, paddingVertical: 10 })
          .children(t(language, "home.progress.weighIns.healthNote")),
      picked !== null &&
        BottomSheet(h, {
          children: Actions(h, picked),
          onClose: Message.Closed(),
          title: titleOf(picked, language),
        })
    );
  },
});
