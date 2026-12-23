import * as Alert from "@effect/ui-native/kit/Alert";
import * as Native from "@effect/ui-native/Native";
import { IsoDate } from "@gloups/domain/rules/calendar";
import { PlannedMeal } from "@gloups/domain/rules/planned";
import * as Arr from "effect/Array";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { formatGrams, formatKcal, formatMealType } from "#format/format";
import { MACROS } from "#format/macros";
import { t } from "#i18n/index";
import { BottomSheet } from "#kit/BottomSheet";
import { Button } from "#kit/Button";
import { DishArt } from "#kit/DishArt";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Eyebrow, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { dayName, plateWeight } from "./planned.ts";

const Message = UiSchema.TaggedEnum({
  PressedAte: {},
  PressedChange: {},
  PressedClose: {},
  PressedRemove: {},
  PressedShop: {},
  /** The person confirmed, or thought again. */
  Answered: { removed: Schema.Boolean },
});
type Message = typeof Message.Type;

export const PlannedSheetEvents = UiSchema.TaggedEnum({
  Closed: {},
  /** It was eaten: log the figures it was planned on. */
  Ate: {},
  /** Take it off the plan. */
  Removed: {},
  /** Another meal is wanted in its place. */
  Changed: {},
  /** Put what it needs on the shopping list. */
  Shopped: {},
});

/** A white group with round corners. */
const Group = <Msg>(h: Look<Msg>) => {
  const { color, radius } = theme(h.reads.app.scheme);

  return h.view.style({
    backgroundColor: color.card,
    borderCurve: "continuous",
    borderRadius: radius.card,
    overflow: "hidden",
  });
};

/** A row of a group, under a hairline but for the first. */
const Line = <Msg>(h: Look<Msg>, index: number) => {
  const { hairline, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return h.view.style({
    borderTopColor: color.line,
    borderTopWidth: index > 0 ? hairline : 0,
    flexDirection: "row",
    gap: space.md,
    marginLeft: space.lg,
    paddingRight: space.lg,
  });
};

const About = <Msg>(
  h: Look<Msg>,
  { date, meal }: { readonly date: string; readonly meal: PlannedMeal }
) => {
  const { app } = h.reads;
  const { space } = theme(app.scheme);
  const name = formatMealType(meal.mealType, app.language);
  const kcal = formatKcal(meal.totalKcal, app.language);

  return h.view.style({ gap: space.xxs }).children(
    Text(h, "meta", "inkSecondary").children(
      t(app.language, "planning.plannedSheet.plannedOn", {
        day: dayName(date, app),
        meal: name,
        mealLower: Str.toLowerCase(name),
      })
    ),
    meal.description !== null &&
      Text(h, "body", "inkSecondary").children(meal.description),
    Text(h, "meta", "inkSecondary").children(
      meal.minutes === null
        ? t(app.language, "planning.plannedSheet.perServing", { kcal })
        : t(app.language, "planning.plannedSheet.perServingMinutes", {
            kcal,
            minutes: meal.minutes,
          })
    )
  );
};

const Macros = <Msg>(h: Look<Msg>, meal: PlannedMeal) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);

  return Group(h)
    .style({ flexDirection: "row", paddingVertical: space.md })
    .children(
      Arr.map(MACROS, ({ key, label }) => {
        const grams = Math.round(meal[`${key}G`]);

        return h.view
          .key(key)
          .props({
            accessibilityLabel: t(language, "planning.macroA11y", {
              grams,
              macro: label(language),
            }),
            accessible: true,
          })
          .style({ alignItems: "center", flex: 1 })
          .children(
            Text(h, "figure", `${key}Text`)
              .props({
                adjustsFontSizeToFit: true,
                minimumFontScale: 0.6,
                numberOfLines: 1,
              })
              .style({ fontSize: 17, lineHeight: 22 })
              .children(formatGrams(grams)),
            Text(h, "caption", "inkSecondary")
              .prop("maxFontSizeMultiplier", 1.3)
              .style({ fontSize: 12 })
              .children(label(language))
          );
      })
    );
};

const Ingredients = (
  h: Look<Message>,
  {
    ingredients,
    shops,
  }: {
    readonly ingredients: PlannedMeal["ingredients"];
    readonly shops: boolean;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const { exact, grams } = plateWeight(ingredients);
  const toList = t(language, "planning.plannedSheet.addToGroceries");

  return h.view.style({ gap: 6 }).children(
    h.view
      .style({
        alignItems: "baseline",
        flexDirection: "row",
        gap: 10,
        justifyContent: "space-between",
        paddingHorizontal: space.lg,
      })
      .children(
        Eyebrow(h).children(t(language, "planning.plannedSheet.whatYouNeed")),
        grams > 0 &&
          Text(h, "caption", "inkSecondary").children(
            exact ? formatGrams(grams) : `~ ${formatGrams(grams)}`
          )
      ),
    Group(h).children(
      Arr.map(ingredients, ({ name, quantity }, index) =>
        Line(h, index)
          .key(String(index))
          .style({
            alignItems: "center",
            minHeight: 44,
            paddingVertical: space.sm,
          })
          .children(
            Text(h, "body").style({ flex: 1 }).children(name),
            quantity !== null &&
              Text(h, "body", "inkSecondary").children(quantity)
          )
      ),
      shops &&
        Line(h, ingredients.length).children(
          Tap(h, { id: "shop", onPress: Message.PressedShop() })
            .prop("accessibilityLabel", toList)
            .style({ flex: 1, justifyContent: "center", minHeight: 44 })
            .children(Text(h, "body", "accentText").children(toList))
        )
    )
  );
};

const Recipe = <Msg>(h: Look<Msg>, steps: PlannedMeal["steps"]) => {
  const { language, scheme } = h.reads.app;
  const { font, space } = theme(scheme);

  return h.view.style({ gap: 6 }).children(
    Eyebrow(h)
      .style({ paddingHorizontal: space.lg })
      .children(
        t(language, "planning.plannedSheet.recipe", { count: steps.length })
      ),
    Group(h).children(
      Arr.map(steps, (step, index) =>
        Line(h, index)
          .key(String(index))
          .style({ paddingVertical: 10 })
          .children(
            Text(h, "body", "accentText")
              .style({ ...font.rounded, minWidth: 18 })
              .children(String(index + 1)),
            Text(h, "body").style({ flex: 1 }).children(step)
          )
      )
    )
  );
};

/**
 * What a planned meal can become: eaten, or nothing. It floats over the screen
 * while it is drawn, and whoever draws it takes it away on any of its events.
 */
export const PlannedSheet = Native.component({
  name: "PlannedSheet",
  props: Schema.Struct({
    meal: PlannedMeal,
    /** The day it is planned for. */
    date: IsoDate,
    /** Offers another meal in its place. */
    changes: Schema.optional(Schema.Boolean),
    /** Offers to put what it needs on the shopping list. */
    shops: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({ logging: Schema.Boolean }),
  message: Message,
  events: PlannedSheetEvents,
  reads: { app: Ambient },
}).make({
  init: () => ({ logging: false }),
  update: {
    Answered: ($, { removed }) =>
      removed ? $.emit(PlannedSheetEvents.Removed()) : $.model,
    // An impatient second press, before the sheet has gone, logs nothing more.
    PressedAte: ($) =>
      $.model.logging
        ? $.model
        : $.evolve({ logging: true }).emit(PlannedSheetEvents.Ate()),
    PressedChange: ($) => $.emit(PlannedSheetEvents.Changed()),
    PressedClose: ($) => $.emit(PlannedSheetEvents.Closed()),
    PressedRemove: ($) => {
      const { language } = $.reads.app;

      return $.run(
        Alert.Alert.make({
          buttons: [
            {
              id: "cancel",
              style: "cancel",
              text: t(language, "common.cancel"),
            },
            {
              id: "remove",
              style: "destructive",
              text: t(language, "planning.plannedSheet.removeAlert.remove"),
            },
          ],
          message: t(language, "planning.plannedSheet.removeAlert.message", {
            title: $.props.meal.title,
          }),
          title: t(language, "planning.plannedSheet.removeAlert.title"),
        }).pipe(
          Command.map((pressed) =>
            Message.Answered({
              removed: Result.getOrUndefined(pressed) === "remove",
            })
          )
        )
      );
    },
    PressedShop: ($) => $.emit(PlannedSheetEvents.Shopped()),
  },
  view: (h, { logging }) => {
    const { language, scheme } = h.reads.app;
    const { color, radius, space } = theme(scheme);
    const { changes = false, date, meal, shops = false } = h.props;

    const picture = h.view
      .style({
        alignItems: "center",
        backgroundColor: color.surface,
        borderCurve: "continuous",
        borderRadius: radius.card,
        height: 132,
        justifyContent: "center",
      })
      .children(
        DishArt(h, {
          mealType: meal.mealType,
          radius: radius.card,
          size: 124,
          title: meal.title,
        })
      );

    const actions = h.view
      .style({ alignItems: "center", flexDirection: "row", gap: space.xs })
      .children(
        Button(h, {
          icon: "check",
          id: "ate",
          label: t(language, "planning.plannedSheet.ate"),
          loading: logging,
          onPress: Message.PressedAte(),
        }).style({ flex: 1 }),
        changes &&
          Button(h, {
            id: "change",
            label: t(language, "planning.plannedSheet.change"),
            onPress: Message.PressedChange(),
            variant: "ghost",
          })
            .prop(
              "accessibilityLabel",
              t(language, "planning.plannedSheet.changeA11y")
            )
            .style({ paddingHorizontal: space.lg }),
        Tap(h, { id: "remove", onPress: Message.PressedRemove() })
          .prop(
            "accessibilityLabel",
            t(language, "planning.plannedSheet.removeA11y")
          )
          .style({
            alignItems: "center",
            backgroundColor: color.surface,
            borderRadius: 25,
            height: 50,
            justifyContent: "center",
            width: 50,
          })
          .children(Icon({ color: color.danger, name: "trash", size: 19 }))
      );

    return BottomSheet(h, {
      background: color.background,
      children: [
        h.scroll
          .style({ flexShrink: 1 })
          .contentContainerStyle({ gap: space.lg })
          .children(
            picture,
            About(h, { date, meal }),
            Macros(h, meal),
            meal.note !== null &&
              Group(h)
                .style({
                  paddingHorizontal: space.lg,
                  paddingVertical: space.md,
                })
                .children(Text(h, "body").children(meal.note)),
            meal.ingredients.length > 0 &&
              Ingredients(h, { ingredients: meal.ingredients, shops }),
            meal.steps.length > 0 && Recipe(h, meal.steps)
          ),
        actions,
      ],
      onClose: Message.PressedClose(),
      title: meal.title,
    });
  },
});
