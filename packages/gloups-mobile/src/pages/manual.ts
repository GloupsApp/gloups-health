import * as Native from "@effect/ui-native/Native";
import { SavedMe } from "@gloups/client/saved";
import { declared, Serving } from "@gloups/domain/rules/meal";
import { formatQuantity } from "@gloups/domain/rules/units";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { formatCalories, formatGrams, formatKcal } from "#format/format";
import { t } from "#i18n/index";
import { beside } from "#kit/beside";
import { Button } from "#kit/Button";
import { Group } from "#kit/Group";
import { Icon } from "#kit/Icon";
import { makeRoom } from "#kit/motion";
import { Scroll } from "#kit/Scroll";
import { Sheet } from "#kit/Sheet";
import { SwipeRow } from "#kit/SwipeRow";
import { Tap } from "#kit/Tap";
import { Eyebrow, Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { Toasts, ToastsMessage } from "#kit/Toasts";
import { UndoRow } from "#kit/UndoRow";
import * as Meals from "#meals/commands";
import { AddFood } from "#meals/components/AddFood";
import { Dot } from "#meals/components/look";
import { LogKnown, Told } from "#meals/log-known";
import { answers } from "#meals/saved";
import { Haptics } from "#native/services/Haptics";
import { SignedIn } from "#session/components/SignedIn";

import { AppRoute } from "../routes.ts";

/** A food of the meal, under a name of its own: two can be the same. */
const Line = Schema.Struct({ id: Schema.Int, food: Serving });
type Line = typeof Line.Type;

const Message = UiSchema.TaggedEnum({
  PressedAdd: {},
  ClosedAdd: {},
  PickedFood: { food: Serving },
  RemovedLine: { id: Schema.Int },
  UndidRemove: {},
  ForgotRemoved: {},
  PressedSave: {},
  Logged: { told: Told },
  Failed: {},
  PressedClose: {},
});
type Message = typeof Message.Type;

/** The hand feels that it did not go. */
class FeelFailure extends Command.Service<FeelFailure>()(
  "manual/FeelFailure",
  {}
) {}

const FeelFailureLive = FeelFailure.toLayer(
  Effect.map(
    Haptics,
    ({ play }) =>
      () =>
        play("error")
  )
);

const back = Router.Back.make({}).pipe(Command.asNoop);

const FoodLine = (h: Look<Message>, { food, id }: Line) => {
  const { hairline, language, largeText, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const { fill, row } = beside(h);
  const { name, portion } = food;
  const quantity = formatQuantity(portion.quantity, portion.unit, language);
  const kcal = formatCalories(portion.kcal, language);
  const removed = () => Message.RemovedLine({ id });

  return SwipeRow(h, {
    key: String(id),
    onEmit: { Picked: removed },
    props: {
      actions: [
        {
          accessibilityLabel: t(language, "logging.manual.removeLabel", {
            name,
          }),
          fill: "danger",
          icon: "trash",
          name: "delete",
        },
      ],
    },
    slots: {
      // The swipe is for the finger; a screen reader has the same removal.
      row: h.view
        .props({
          accessibilityActions: [
            {
              label: t(language, "logging.mealItemRow.remove"),
              name: "delete",
            },
          ],
          accessibilityLabel: `${name}, ${quantity}, ${kcal}`,
          accessible: true,
        })
        .on("accessibilityAction", removed)
        .style({ backgroundColor: color.card, paddingLeft: space.lg })
        .children(
          h.view
            .style({
              alignItems: "center",
              borderBottomColor: color.line,
              borderBottomWidth: hairline,
              columnGap: space.md,
              minHeight: 48,
              paddingRight: space.lg,
              ...row,
            })
            .children(
              Text(h, "body")
                .prop("numberOfLines", 2)
                .style(fill)
                .children(name),
              Text(h, "caption", "inkSecondary").children(quantity),
              Text(h, "bodyStrong")
                .style({
                  minWidth: 64,
                  textAlign: largeText ? "left" : "right",
                })
                .children(kcal)
            )
        ),
    },
  });
};

const MACROS = [
  { key: "protein", name: "protein" },
  { key: "carb", name: "carbs" },
  { key: "fat", name: "fat" },
] as const;

/** What the foods add up to. */
const Total = (h: Look<Message>, lines: readonly Line[]) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const sum = (figure: "carbG" | "fatG" | "kcal" | "proteinG") =>
    Num.sumAll(Arr.map(lines, ({ food }) => food.portion[figure]));

  return Group(h)
    .style({
      gap: space.xs,
      paddingHorizontal: space.lg,
      paddingVertical: 14,
    })
    .children(
      h.view
        .style({ alignItems: "baseline", flexDirection: "row", gap: 5 })
        .children(
          Text(h, "figureLarge")
            .props({
              adjustsFontSizeToFit: true,
              minimumFontScale: 0.6,
              numberOfLines: 1,
            })
            .style({ flexShrink: 1 })
            .children(formatKcal(sum("kcal"), language)),
          Text(h, "meta", "inkSecondary").children("cal")
        ),
      h.view
        .style({ columnGap: 14, flexDirection: "row", flexWrap: "wrap" })
        .children(
          Arr.map(MACROS, ({ key, name }) =>
            h.view
              .key(key)
              .style({ alignItems: "center", flexDirection: "row", gap: 5 })
              .children(
                Dot(h, key),
                Text(h, "caption", "inkSecondary").children(
                  `${t(language, `logging.manual.${name}`)} ${formatGrams(sum(`${key}G`))}`
                )
              )
          )
        )
    );
};

/**
 * A meal logged without the model: picked from what this person already eats,
 * or typed in. This is what the day's last analysis leaves behind, and the way
 * in when there is no network worth waiting for.
 */
const Page = Native.component({
  name: "ManualPage",
  props: Schema.Struct(AppRoute.routes.Manual.search),
  model: Schema.Struct({
    lines: Schema.Array(Line),
    /** The name of the next one. */
    next: Schema.Int,
    adding: Schema.Boolean,
    /** Whether the sheet that adds a food was open before. */
    added: Schema.Boolean,
    /** The one just taken off, and where it was. */
    removed: Schema.NullOr(Schema.Struct({ line: Line, at: Schema.Int })),
    saving: Schema.Boolean,
    failed: Schema.Boolean,
  }),
  message: Message,
  reads: { app: Ambient, person: SignedIn },
  queries: {
    me: { query: SavedMe, args: ({ reads }) => ({ person: reads.person }) },
  },
}).make({
  init: () => ({
    added: false,
    adding: true,
    failed: false,
    lines: [],
    next: 0,
    removed: null,
    saving: false,
  }),
  update: {
    ClosedAdd: ($) => $.evolve({ added: true, adding: false }),
    Failed: ($) =>
      $.evolve({ failed: true, saving: false }).run(FeelFailure.make({})),
    ForgotRemoved: ($) => $.evolve({ removed: () => null }),
    Logged: ($, { told }) =>
      $.send(Toasts, ToastsMessage.Shown({ toast: told })).run(back),
    PickedFood: ($, { food }) =>
      $.evolve({
        added: true,
        adding: false,
        lines: (lines) => Arr.append(lines, { food, id: $.model.next }),
        next: (next) => next + 1,
      }).viewTransition(makeRoom($.reads.app)),
    PressedAdd: ($) => $.evolve({ adding: true }),
    PressedClose: ($) => $.run(back),
    PressedSave: ($) => {
      const { lines, saving } = $.model;

      return saving || !Arr.isReadonlyArrayNonEmpty(lines)
        ? $.model
        : $.evolve({ failed: false, saving: true }).run(
            LogKnown.make({
              date: $.props.date,
              instead: $.props.meal,
              known: {
                favorite: null,
                items: Arr.map(lines, ({ food }) => declared(food)),
                source: "manual",
                spread: 0,
                title: lines[0].food.name,
              },
              language: $.reads.app.language,
              online: answers($.queries.me),
              person: $.reads.person,
            }).pipe(
              Command.match({
                onFailure: () => Message.Failed(),
                onSuccess: (told) => Message.Logged({ told }),
              })
            )
          );
    },
    RemovedLine: ($, { id }) => {
      const { lines } = $.model;
      const found = Arr.findFirstWithIndex(lines, (line) => line.id === id);

      return Option.match(found, {
        onNone: () => $.model,
        onSome: ([line, at]) =>
          $.evolve({
            lines: () => Arr.filter(lines, (one) => one.id !== id),
            removed: () => ({ at, line }),
          }).viewTransition(makeRoom($.reads.app)),
      });
    },
    UndidRemove: ($) => {
      const { lines, removed } = $.model;

      return removed === null
        ? $.model
        : $.evolve({
            lines: () => [
              ...Arr.take(lines, removed.at),
              removed.line,
              ...Arr.drop(lines, removed.at),
            ],
            removed: () => null,
          }).viewTransition(makeRoom($.reads.app));
    },
  },
  view: (h, { added, adding, failed, lines, removed, saving }) => {
    const { insets, language, scheme } = h.reads.app;
    const { color, space } = theme(scheme);
    const isEmpty = Arr.isReadonlyArrayEmpty(lines);
    const addFood = t(language, "logging.mealResult.addFood");

    const addRow = Tap(h, { id: "add", onPress: Message.PressedAdd() })
      .prop("accessibilityLabel", addFood)
      .style({
        alignItems: "center",
        flexDirection: "row",
        gap: space.md,
        minHeight: 48,
        paddingHorizontal: space.lg,
      })
      .children(
        h.view
          .style({
            alignItems: "center",
            backgroundColor: color.primaryFill,
            borderRadius: 11,
            height: 22,
            justifyContent: "center",
            width: 22,
          })
          .children(
            Icon({
              color: color.onPrimary,
              name: "plus",
              size: 12,
              weight: "bold",
            })
          ),
        Text(h, "body", "accentText").children(addFood)
      );

    const page = Scroll(h, { sheet: true })
      .contentContainerStyle({
        gap: space.md,
        paddingBottom: 24,
        paddingTop: space.xs,
      })
      .children(
        Heading(h, "title").children(t(language, "logging.manual.title")),
        Total(h, lines),
        isEmpty &&
          Text(h, "body", "inkSecondary")
            .style({ paddingHorizontal: space.lg })
            .children(t(language, "logging.manual.intro")),
        h.view.style({ gap: 6, marginTop: space.sm }).children(
          Eyebrow(h)
            .style({ paddingHorizontal: space.lg })
            .children(t(language, "logging.manual.foods")),
          Group(h).children(
            Arr.map(lines, (line) => FoodLine(h, line)),
            addRow
          ),
          !isEmpty &&
            Text(h, "caption", "inkSecondary")
              .style({ paddingHorizontal: space.lg })
              .children(t(language, "logging.manual.swipeHint"))
        ),
        failed &&
          Text(h, "caption", "danger")
            .prop("role", "alert")
            .style({ paddingHorizontal: space.lg })
            .children(t(language, "logging.manual.failed"))
      );

    const foot = h.view
      .style({
        gap: space.sm,
        paddingBottom: insets.bottom + space.lg,
        paddingHorizontal: space.screen,
      })
      .children(
        removed !== null &&
          UndoRow(h, {
            key: `removed:${removed.line.id}`,
            onEmit: {
              Expired: () => Message.ForgotRemoved(),
              Undone: () => Message.UndidRemove(),
            },
            props: { name: removed.line.food.name },
          }),
        Button(h, {
          disabled: isEmpty,
          id: "save",
          label: t(language, "logging.manual.save"),
          loading: saving,
          onPress: Message.PressedSave(),
        })
      );

    return Sheet(h, {
      children: [
        page,
        foot,
        adding &&
          AddFood(h, {
            onEmit: {
              Closed: () => Message.ClosedAdd(),
              Described: () => Message.ClosedAdd(),
              Picked: ({ food }) => Message.PickedFood({ food }),
            },
            // A sentence written elsewhere names the first food to fill in.
            props: { asks: false, prefill: added ? undefined : h.props.q },
          }),
      ],
      onClose: Message.PressedClose(),
    });
  },
});

export const ManualPage = Page.pipe(
  Component.provide([Meals.layer, FeelFailureLive])
);
