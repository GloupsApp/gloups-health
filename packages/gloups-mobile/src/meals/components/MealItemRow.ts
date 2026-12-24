import * as Native from "@effect/ui-native/Native";
import { DayLine } from "@gloups/domain/Day/Meal";
import { COUNTED_CONFIDENCE } from "@gloups/domain/rules/meal";
import { formatPortion } from "@gloups/domain/rules/units";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Schema from "effect/Schema";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { QuantityEditor } from "#cards/QuantityEditor";
import { formatCalories } from "#format/format";
import { MACROS } from "#format/macros";
import { formatDecimal } from "#i18n/format";
import { t } from "#i18n/index";
import { Icon, type IconName } from "#kit/Icon";
import { arrive, makeRoom } from "#kit/motion";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme, type Tone } from "#kit/theme";

import { MealEdit } from "../edits.ts";
import { Answer, Dot, rule } from "./look.ts";

const Message = UiSchema.TaggedEnum({
  PressedRow: {},
  PressedPin: {},
  /** A press that changes the food. */
  Changed: { edit: MealEdit },
});
type Message = typeof Message.Type;

export const MealItemRowEvents = UiSchema.TaggedEnum({
  Edited: { edit: MealEdit },
  /** Keep it as a favourite, or stop. */
  PressedPin: {},
});

/** The gap a line leaves for the dot of a food to check. */
const INDENT = 15;

/** The foods it may be instead, and how to settle one nobody could name. */
const Alternatives = (
  h: Look<Message>,
  {
    item,
    removes,
    settled,
  }: {
    readonly item: DayLine;
    readonly removes: boolean;
    readonly settled: boolean;
  }
) => {
  const { language } = h.reads.app;
  const { id: itemId, name } = item;

  return h.view
    .style({
      alignItems: "center",
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 6,
    })
    .children(
      settled
        ? Text(h, "caption", "inkSecondary").children(
            t(language, "logging.itemAlternatives.orRather")
          )
        : Answer(h, {
            id: "confirm",
            label: t(language, "logging.itemAlternatives.confirmLabel", {
              name,
            }),
            onPress: Message.Changed({ edit: MealEdit.Confirmed({ itemId }) }),
            says: t(language, "logging.itemAlternatives.confirm"),
            tone: "accentText",
          }),
      Arr.map(item.alternatives, (other) =>
        Answer(h, {
          id: `swap:${other.name}`,
          label: t(language, "logging.itemAlternatives.swapLabel", {
            alternative: other.name,
            name,
          }),
          onPress: Message.Changed({
            edit: MealEdit.Swapped({ itemId, name: other.name }),
          }),
          says: `${other.name} · ${formatCalories(other.kcal, language)}`,
          tone: "inkOnSurface",
        }).key(other.name)
      ),
      !settled &&
        removes &&
        Answer(h, {
          id: "never",
          label: t(language, "logging.itemAlternatives.removeLabel", { name }),
          onPress: Message.Changed({ edit: MealEdit.Removed({ itemId }) }),
          says: t(language, "logging.itemAlternatives.remove"),
          tone: "inkSecondary",
        })
    );
};

/** The grams of each macro of an opened food, and of alcohol when it has some. */
const Macros = <Msg>(h: Look<Msg>, { portion }: DayLine) => {
  const { language, scheme } = h.reads.app;
  const { color, radius, space } = theme(scheme);
  const cells: {
    readonly key: string;
    readonly label: string;
    readonly grams: number;
    readonly tone: Tone;
  }[] = Arr.map(MACROS, ({ key, label }) => ({
    grams: portion[`${key}G`],
    key,
    label: label(language),
    tone: `${key}Text`,
  }));

  if (portion.alcoholG > 0) {
    cells.push({
      grams: portion.alcoholG,
      key: "alcohol",
      label: t(language, "logging.mealItemRow.alcohol"),
      tone: "accentText",
    });
  }

  return h.view
    .pipe(arrive(h.reads.app, 1))
    .style({
      backgroundColor: color.background,
      borderCurve: "continuous",
      borderRadius: radius.tile,
      flexDirection: "row",
      gap: space.sm,
      paddingHorizontal: space.md,
      paddingVertical: 9,
    })
    .children(
      Arr.map(cells, ({ grams, key, label, tone }) =>
        h.view
          .key(key)
          .style({ flex: 1, minWidth: 0 })
          .children(
            Text(h, "caption", tone)
              .props({ adjustsFontSizeToFit: true, numberOfLines: 1 })
              .style({ fontSize: 12 })
              .children(label),
            Text(h, "meta").children(
              `${formatDecimal(Num.round(grams, 1), language)} g`
            )
          )
      )
    );
};

/** One action of an opened food: an icon and a word. */
const Action = (
  h: Look<Message>,
  {
    icon,
    label,
    onPress,
    solid = false,
    text,
    tone,
  }: {
    readonly icon: IconName;
    readonly text: string;
    readonly label: string;
    readonly tone: Tone;
    readonly solid?: boolean;
    readonly onPress: Message;
  }
) => {
  const { color, radius } = theme(h.reads.app.scheme);

  return Tap(h, { id: icon, onPress })
    .prop("accessibilityLabel", label)
    .style({
      alignItems: "center",
      backgroundColor: color.surface,
      borderRadius: radius.tile,
      flex: 1,
      flexDirection: "row",
      gap: 6,
      justifyContent: "center",
      minHeight: 44,
    })
    .children(
      Icon({
        color: color[tone],
        name: icon,
        size: 15,
        solid,
        weight: "light",
      }),
      Text(h, "meta", tone).children(text)
    );
};

/** The closed line of a food: its name, portion and figure. */
const Header = (
  h: Look<Message>,
  {
    item: { name, portion },
    open,
    settled,
  }: {
    readonly item: DayLine;
    readonly open: boolean;
    readonly settled: boolean;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const { grams, kcal, quantity, unit } = portion;

  return Tap(h, {
    id: "row",
    onPress: Message.PressedRow(),
    state: { expanded: open },
  })
    .prop(
      "accessibilityLabel",
      t(
        language,
        open
          ? "logging.mealItemRow.hideDetail"
          : "logging.mealItemRow.showDetail",
        { name }
      )
    )
    .style({
      alignItems: "center",
      flexDirection: "row",
      gap: space.sm,
      minHeight: 26,
    })
    .children(
      !settled && Dot(h, "accent"),
      // The name owns its line: beside the portion and the figure it was four
      // characters wide.
      h.view.style({ flex: 1, gap: 1, minWidth: 0 }).children(
        Text(h, open ? "bodyStrong" : "body")
          .prop("numberOfLines", 2)
          .children(name),
        h.view
          .style({
            alignItems: "center",
            flexDirection: "row",
            flexWrap: "wrap",
            gap: 6,
          })
          .children(
            Text(h, "caption", "inkSecondary").children(
              formatPortion(quantity, unit, grams, language)
            ),
            !settled &&
              Text(h, "meta", "accentText").children(
                t(language, "logging.mealItemRow.toCheck")
              )
          )
      ),
      Text(h, "body", "inkSecondary").children(formatCalories(kcal, language)),
      open &&
        h.view.style({ transform: [{ rotate: "180deg" }] }).children(
          Icon({
            color: color.inkTertiary,
            name: "chevronDown",
            size: 13,
            weight: "bold",
          })
        )
    );
};

/**
 * One food of a meal, a row of a grouped list. Closed, it is a name, a portion
 * and a figure; touched, it opens in place on the portion, its macros and what
 * else it may be, so a wrong portion never costs a second analysis. One nobody
 * could name carries a dot and its one-tap answers without being opened.
 */
export const MealItemRow = Native.component({
  name: "MealItemRow",
  props: Schema.Struct({
    item: DayLine,
    /** Draws a line above it: for every row but the first. */
    divider: Schema.Boolean,
    /** Offers to take it out: not for the last food of a meal. */
    removes: Schema.Boolean,
    /** Offers to make a meal of its own of it. */
    splits: Schema.Boolean,
    /** Whether it is a favourite. Null offers no star. */
    pinned: Schema.NullOr(Schema.Boolean),
  }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Message,
  events: MealItemRowEvents,
  reads: { app: Ambient },
}).make({
  init: () => ({ open: false }),
  update: {
    Changed: ($, { edit }) => $.emit(MealItemRowEvents.Edited({ edit })),
    PressedPin: ($) => $.emit(MealItemRowEvents.PressedPin()),
    PressedRow: ($) =>
      $.evolve({ open: (open) => !open }).viewTransition(makeRoom($.reads.app)),
  },
  view: (h, { open }) => {
    const { language, scheme } = h.reads.app;
    const { space } = theme(scheme);
    const { divider, item, pinned, removes, splits } = h.props;
    const { grams, quantity, unit } = item.portion;
    const { id: itemId, name } = item;
    const settled = item.confidence >= COUNTED_CONFIDENCE;

    const actions = h.view
      .pipe(arrive(h.reads.app, 2))
      .style({ flexDirection: "row", gap: space.sm })
      .children(
        pinned !== null &&
          Action(h, {
            icon: "star",
            label: t(
              language,
              pinned
                ? "logging.mealItemRow.unpinLabel"
                : "logging.mealItemRow.pinLabel",
              { name }
            ),
            onPress: Message.PressedPin(),
            solid: pinned,
            text: t(
              language,
              pinned ? "logging.mealItemRow.pinned" : "logging.mealItemRow.pin"
            ),
            tone: pinned ? "accentText" : "inkOnSurface",
          }),
        splits &&
          removes &&
          Action(h, {
            icon: "external",
            label: t(language, "logging.mealItemRow.detachLabel", { name }),
            onPress: Message.Changed({ edit: MealEdit.SplitOff({ itemId }) }),
            text: t(language, "logging.mealItemRow.detach"),
            tone: "inkOnSurface",
          }),
        removes &&
          Action(h, {
            icon: "trash",
            label: t(language, "logging.mealItemRow.removeLabel", { name }),
            onPress: Message.Changed({ edit: MealEdit.Removed({ itemId }) }),
            text: t(
              language,
              pinned === null && !splits
                ? "logging.mealItemRow.removeFromMeal"
                : "logging.mealItemRow.remove"
            ),
            tone: "danger",
          })
      );

    return h.view
      .style({
        ...rule(h, divider),
        gap: 10,
        paddingRight: space.lg,
        paddingVertical: 11,
      })
      .children(
        Header(h, { item, open, settled }),
        // On the line itself, so checking the plate takes no opening.
        !settled &&
          h.view
            .style({ marginLeft: INDENT })
            .children(Alternatives(h, { item, removes, settled })),
        open &&
          h.view.pipe(arrive(h.reads.app)).children(
            QuantityEditor(h, {
              onEmit: {
                Changed: (changed) =>
                  Message.Changed({
                    edit: MealEdit.Resized({
                      itemId,
                      quantity: changed.quantity,
                      unit: changed.unit,
                    }),
                  }),
              },
              props: { grams, quantity, unit },
            })
          ),
        open && Macros(h, item),
        open &&
          settled &&
          Arr.isReadonlyArrayNonEmpty(item.alternatives) &&
          h.view
            .pipe(arrive(h.reads.app, 1))
            .children(Alternatives(h, { item, removes, settled })),
        open && (pinned !== null || removes) && actions
      );
  },
});
