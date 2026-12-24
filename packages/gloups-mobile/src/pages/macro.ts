import * as Native from "@effect/ui-native/Native";
import { SavedDay } from "@gloups/client/saved";
import type { DaySummary } from "@gloups/domain/rules/day";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { SourcesLink } from "#cards/SourcesLink";
import { ArrowRow, lineStyle } from "#days/components/Disclosure";
import { personal, readDay, sheetOf } from "#days/day";
import { partOf } from "#days/ring";
import { formatGrams, formatKcal, formatMealType } from "#format/format";
import { type Macro, MACROS } from "#format/macros";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Scroll } from "#kit/Scroll";
import { Sheet } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Eyebrow, Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { SignedIn } from "#session/components/SignedIn";
import { PhoneTime, ticking } from "#sync/clock";

import { AppRoute } from "../routes.ts";

const Told = Schema.Literals(["what", "where"]);

const Message = UiSchema.TaggedEnum({
  Ticked: { time: PhoneTime },
  PressedClose: {},
  Toggled: { told: Told },
  OpenedMeal: { id: Schema.String },
});
type Message = typeof Message.Type;

/** A white group with round corners. */
const Card = (h: Look<Message>) => {
  const { color, radius } = theme(h.reads.app.scheme);

  return h.view.style({
    backgroundColor: color.card,
    borderRadius: radius.card,
    overflow: "hidden",
  });
};

/** What was eaten of it, against its target. */
const Figure = (
  h: Look<Message>,
  { macro, summary }: { readonly macro: Macro; readonly summary: DaySummary }
) => {
  const { language, scheme } = h.reads.app;
  const { color, space, text } = theme(scheme);
  const { consumedG, targetG } = summary[macro.key];
  const label = macro.label(language);
  const bar = { borderRadius: 3, height: 6 };

  return Card(h)
    .props({
      accessibilityLabel: t(language, "details.macro.summaryLabel", {
        count: Math.round(consumedG),
        label,
        target: Math.round(targetG),
      }),
      accessible: true,
    })
    .style({ gap: 2, padding: space.lg })
    .children(
      Heading(h, "heading").children(label),
      Text(h, "body", "inkSecondary")
        .props({
          adjustsFontSizeToFit: true,
          minimumFontScale: 0.6,
          numberOfLines: 1,
        })
        .children(
          h.text
            .style({ ...text.figureLarge, color: color[`${macro.key}Text`] })
            .children(String(Math.round(consumedG))),
          ` / ${formatGrams(targetG)}`
        ),
      h.view
        .style({
          ...bar,
          backgroundColor: color.track,
          marginTop: 4,
          overflow: "hidden",
        })
        .children(
          h.view.style({
            ...bar,
            backgroundColor: color[macro.key],
            width: `${partOf({ part: consumedG, whole: targetG }) * 100}%`,
          })
        )
    );
};

/** What is left of it today, in grams and, where it has any, in calories. */
const leftOf = (
  h: Look<Message>,
  { macro, summary }: { readonly macro: Macro; readonly summary: DaySummary }
): string => {
  const { language } = h.reads.app;
  const { consumedG, targetG } = summary[macro.key];
  const grams = Math.round(targetG - consumedG);

  if (grams <= 0) {
    return grams === 0
      ? t(language, "details.macro.reached")
      : t(language, "details.macro.reachedOver", { grams: -grams });
  }

  return macro.kcalPerG === null
    ? t(language, "details.macro.left", { grams })
    : t(language, "details.macro.leftKcal", {
        grams,
        kcal: formatKcal(grams * macro.kcalPerG, language),
      });
};

/** The meals it came from today, the largest share first. */
const Sources = (
  h: Look<Message>,
  { macro, summary }: { readonly macro: Macro; readonly summary: DaySummary }
) => {
  const { language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const field = `${macro.key}G` as const;
  const meals = Arr.sort(
    Arr.filter(summary.meals, (meal) => meal[field] > 0),
    Order.mapInput(
      Order.flip(Order.Number),
      (meal: DaySummary["meals"][number]) => meal[field]
    )
  );

  return (
    Arr.isReadonlyArrayNonEmpty(meals) && [
      Eyebrow(h)
        .style({
          marginBottom: 6,
          marginHorizontal: space.lg,
          marginTop: space.xl,
        })
        .children(t(language, "details.macro.sources")),
      Card(h).children(
        Arr.map(meals, (meal, index) => {
          const mealType = formatMealType(meal.mealType, language);

          return h.view
            .key(meal.id)
            .style(lineStyle(h, { isFirst: index === 0 }))
            .children(
              Tap(h, {
                id: `meal:${meal.id}`,
                onPress: Message.OpenedMeal({ id: meal.id }),
              })
                .prop(
                  "accessibilityLabel",
                  t(language, "details.macro.mealLabel", {
                    count: Math.round(meal[field]),
                    mealType,
                    title: meal.title,
                  })
                )
                .style({
                  alignItems: "baseline",
                  flexDirection: "row",
                  gap: 10,
                  paddingVertical: 11,
                })
                .children(
                  h.view
                    .style({ flex: 1 })
                    .children(
                      Text(h, "body").children(meal.title),
                      Text(h, "caption", "inkSecondary").children(mealType)
                    ),
                  Text(h, "bodyStrong")
                    .style({ color: color[`${macro.key}Text`] })
                    .children(formatGrams(meal[field]))
                )
            );
        })
      ),
    ]
  );
};

/** One macro of today: how much of it, what it does, and where it came from. */
export const MacroPage = Native.component({
  name: "MacroPage",
  props: Schema.Struct(AppRoute.routes.Macro.params),
  model: Schema.Struct({
    opened: Schema.NullOr(Told),
    time: Schema.NullOr(PhoneTime),
  }),
  message: Message,
  queries: {
    ...personal,
    day: {
      query: SavedDay,
      args: ({ model, reads }) =>
        sheetOf({ date: model.time?.date, person: reads.person }),
      dropPrevious: true,
    },
  },
  reads: { app: Ambient, person: SignedIn },
}).make({
  init: () => ({ opened: null, time: null }),
  update: {
    // The meal takes the place of this sheet.
    OpenedMeal: ($, { id }) =>
      $.model.time === null
        ? $.model
        : $.run(
            AppRoute.Meal.replace({
              params: { id },
              search: { date: $.model.time.date },
            }).pipe(Command.asNoop)
          ),
    PressedClose: ($) => $.run(Router.Back.make({}).pipe(Command.asNoop)),
    Ticked: ($, { time }) => $.evolve({ time: () => time }),
    Toggled: ($, { told }) =>
      $.evolve({ opened: (opened) => (opened === told ? null : told) }),
  },
  subscriptions: () => [ticking((time) => Message.Ticked({ time }))],
  view: (h, { opened, time }) => {
    const { app, person } = h.reads;
    const { language, scheme } = app;
    const { color, font, space } = theme(scheme);
    const macro = Arr.findFirst(MACROS, ({ key }) => key === h.props.key).pipe(
      Option.getOrNull
    );
    const { shown, trouble } =
      time === null
        ? { shown: null, trouble: null }
        : readDay({ ...time, person, queries: h.queries });

    // No such macro, or a day nobody could read: a way out, not a blank.
    if (macro === null || (shown === null && trouble !== null)) {
      return h.view
        .style({
          alignItems: "center",
          backgroundColor: color.background,
          flex: 1,
          gap: 16,
          justifyContent: "center",
          padding: 30,
        })
        .children(
          Text(h, "body", "inkSecondary")
            .style({ textAlign: "center" })
            .children(t(language, "details.macro.missing")),
          Button(h, {
            id: "close",
            label: t(language, "common.close"),
            onPress: Message.PressedClose(),
            size: "compact",
            variant: "secondary",
          })
        );
    }

    return Sheet(h, {
      children:
        shown !== null &&
        Scroll(h, { sheet: true }).children(
          Figure(h, { macro, summary: shown.summary }),
          Text(h, "caption", "inkSecondary")
            .style({ marginHorizontal: space.lg, marginTop: space.sm })
            .children(leftOf(h, { macro, summary: shown.summary })),
          Card(h)
            .style({ marginTop: space.xl })
            .children(
              Arr.map(Told.literals, (told, index) =>
                h.view
                  .key(told)
                  .style(lineStyle(h, { isFirst: index === 0 }))
                  .children(
                    ArrowRow(h, {
                      id: told,
                      isOpen: opened === told,
                      label: t(language, `details.macro.${told}`),
                      onPress: Message.Toggled({ told }),
                    }),
                    opened === told &&
                      Text(h, "label", "inkSecondary")
                        .style({ ...font.body, paddingBottom: 14 })
                        .children(macro[told](language))
                  )
              ),
              h.view
                .style(lineStyle(h, { isFirst: false }))
                .children(SourcesLink(h, { props: { look: "row" } }))
            ),
          Sources(h, { macro, summary: shown.summary })
        ),
      onClose: Message.PressedClose(),
    });
  },
});
