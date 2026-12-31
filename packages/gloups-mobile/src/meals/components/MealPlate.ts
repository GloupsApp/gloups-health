import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";
import * as Native from "@effect/ui-native/Native";
import { type DayLine, DayMeal } from "@gloups/domain/Day/Meal";
import { MealTip } from "@gloups/domain/Library/tips";
import { COUNTED_CONFIDENCE, totalsOf } from "@gloups/domain/rules/meal";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { MealPhoto } from "#cards/MealPhoto";
import { SourcesLink } from "#cards/SourcesLink";
import { formatCalories, formatGrams, formatKcal } from "#format/format";
import { MACROS } from "#format/macros";
import { t } from "#i18n/index";
import { Group } from "#kit/Group";
import { Icon } from "#kit/Icon";
import { arrive } from "#kit/motion";
import { Tap } from "#kit/Tap";
import { Eyebrow, Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { PhoneTime } from "#sync/clock";

import { MealEdit } from "../edits.ts";
import { Answer, Dot, rule } from "./look.ts";
import { MealItemRow } from "./MealItemRow.ts";
import { MealMoment } from "./MealMoment.ts";

const Message = UiSchema.TaggedEnum({
  Changed: { edit: MealEdit },
  PressedAdd: {},
  PressedCorrect: {},
  PressedPhoto: {},
  PressedPin: { itemId: Schema.String },
});
type Message = typeof Message.Type;

const MealPlateEvents = UiSchema.TaggedEnum({
  Edited: { edit: MealEdit },
  PressedAdd: {},
  PressedCorrect: {},
  PressedPhoto: {},
  /** Keep the food as a favourite, or stop. */
  PressedPin: { itemId: Schema.String },
});

const isSure = ({ confidence }: DayLine) => confidence >= COUNTED_CONFIDENCE;

/** The macros on the headline; fibre waits in the opened rows. */
const LINE = Arr.filter(MACROS, ({ key }) => key !== "fiber");

/** Several photos keep the square: three of them and a count. */
const Thumbnails = (h: Look<Message>, meal: DayMeal) => {
  const { language, scheme } = h.reads.app;
  const { color, radius } = theme(scheme);
  const { mealType, photos, source, title } = meal;
  const count = photos.length;
  const small = (photo: string) =>
    MealPhoto(h, { mealType, photo, radius: 0, size: 28, source });

  const square = h.view
    .style({
      borderCurve: "continuous",
      borderRadius: radius.tile,
      flexDirection: "row",
      flexWrap: "wrap",
      height: 56,
      overflow: "hidden",
      width: 56,
    })
    .children(
      Arr.map(Arr.take(photos, count > 4 ? 3 : 4), small),
      count > 4 &&
        h.view
          .style({
            alignItems: "center",
            backgroundColor: color.surface,
            height: 28,
            justifyContent: "center",
            width: 28,
          })
          .children(Text(h, "meta", "inkOnSurface").children(`+${count - 3}`))
    );

  return Tap(h, {
    dim: false,
    disabled: count === 0,
    id: "photo",
    onPress: Message.PressedPhoto(),
  })
    .props({
      accessibilityLabel:
        count > 1
          ? t(language, "home.headline.photos", { n: count })
          : t(language, "home.headline.photo"),
      // A drawing leads nowhere.
      accessible: count > 0,
    })
    .children(
      count > 1
        ? square
        : MealPhoto(h, {
            mealType,
            photo: photos[0],
            radius: radius.tile,
            size: 56,
            source,
            title,
          })
    );
};

/** The top of a meal: what it was, when, what it costs, and its macros. */
const Headline = (
  h: Look<Message>,
  {
    at,
    meal,
    thumbnail,
  }: {
    readonly at: PhoneTime;
    readonly meal: DayMeal;
    readonly thumbnail: boolean;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const totals = totalsOf(meal);

  const figure = h.view
    .style({ alignItems: "baseline", flexDirection: "row", gap: 6 })
    .children(
      Text(h, "figureLarge")
        .props({
          adjustsFontSizeToFit: true,
          minimumFontScale: 0.6,
          numberOfLines: 1,
        })
        .style({ flexShrink: 1 })
        .children(formatKcal(totals.totalKcal, language)),
      // Values that were declared claim no estimate.
      Text(h, "caption", "inkSecondary").children(
        totals.kcalLow === totals.kcalHigh
          ? "cal"
          : t(language, "home.headline.approx")
      )
    );

  const macros = h.view
    .props({
      accessibilityLabel: Arr.join(
        Arr.map(LINE, ({ key, label }) =>
          t(language, "home.headline.macro", {
            count: Math.round(totals[`${key}G`]),
            label: label(language),
          })
        ),
        ", "
      ),
      accessible: true,
    })
    .style({ columnGap: 12, flexDirection: "row", flexWrap: "wrap", rowGap: 2 })
    .children(
      Arr.map(LINE, ({ key, short }) =>
        h.view
          .key(key)
          .style({ alignItems: "center", flexDirection: "row", gap: 5 })
          .children(
            Dot(h, key),
            Text(h, "caption", "inkSecondary").children(
              `${formatGrams(totals[`${key}G`])} ${Str.toLowerCase(short(language))}`
            )
          )
      )
    );

  return h.view.style({ gap: space.md }).children(
    h.view
      .style({ alignItems: "center", flexDirection: "row", gap: space.md })
      .children(
        thumbnail && Thumbnails(h, meal),
        h.view.style({ flex: 1, gap: 3, minWidth: 0 }).children(
          Heading(h, "bodyStrong").children(meal.title),
          MealMoment(h, {
            onEmit: {
              Eaten: (eaten) =>
                Message.Changed({ edit: MealEdit.Eaten({ at: eaten.at }) }),
              Filed: ({ mealType }) =>
                Message.Changed({ edit: MealEdit.Filed({ mealType }) }),
            },
            props: { at, eatenAt: meal.eatenAt, mealType: meal.mealType },
          })
        )
      ),
    h.view
      .style({ gap: space.xs })
      .children(figure, macros, SourcesLink(h, { props: { look: "line" } }))
  );
};

/**
 * The one thing a photo cannot tell: how it was cooked. The estimate counted
 * some fat it never saw; the first answer keeps it, the second takes it out.
 */
const Cooking = (
  h: Look<Message>,
  {
    assumed,
    divider,
  }: { readonly assumed: readonly DayLine[]; readonly divider: boolean }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const grams = Num.sumAll(
    Arr.map(assumed, ({ portion }) => portion.grams ?? portion.quantity)
  );
  const kcal = Num.sumAll(Arr.map(assumed, ({ portion }) => portion.kcal));
  const answer = (fat: boolean) =>
    Message.Changed({ edit: MealEdit.Cooked({ fat }) });

  return h.view
    .key("cooking")
    .style({
      ...rule(h, divider),
      gap: 10,
      paddingRight: space.lg,
      paddingVertical: 11,
    })
    .children(
      h.view
        .style({
          alignItems: "center",
          flexDirection: "row",
          gap: space.sm,
          minHeight: 26,
        })
        .children(
          Dot(h, "accent"),
          h.view.style({ flex: 1, gap: 1, minWidth: 0 }).children(
            Text(h, "body").children(
              t(language, "logging.mealResult.cooking.title")
            ),
            Text(h, "caption", "inkSecondary").children(
              t(language, "logging.mealResult.cooking.grams", {
                grams: Math.round(grams),
              })
            )
          ),
          Text(h, "body", "inkSecondary").children(
            formatCalories(kcal, language)
          )
        ),
      h.view
        .style({
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 6,
          marginLeft: 15,
        })
        .children(
          Answer(h, {
            id: "fat",
            label: t(language, "logging.mealResult.cooking.yesLabel"),
            onPress: answer(true),
            says: t(language, "logging.mealResult.cooking.yes"),
            tone: "accentText",
          }),
          Answer(h, {
            id: "no-fat",
            label: t(language, "logging.mealResult.cooking.noLabel"),
            onPress: answer(false),
            says: t(language, "logging.mealResult.cooking.no"),
            tone: "inkOnSurface",
          })
        )
    );
};

/** The one way to lighten the plate worth showing, as its last line. */
const TipLine = (h: Look<Message>, { action, deltaKcal, text }: MealTip) => {
  const { language, scheme } = h.reads.app;
  const { color, font, space } = theme(scheme);
  const moved = formatCalories(Math.abs(deltaKcal), language);

  return Tap(h, {
    id: "tip",
    onPress: Message.Changed({ edit: MealEdit.TookTip({ action }) }),
  })
    .key("tip")
    .prop("accessibilityLabel", text)
    .style({
      ...rule(h, true),
      alignItems: "center",
      flexDirection: "row",
      gap: space.sm,
      minHeight: 52,
      paddingRight: space.lg,
      paddingVertical: 11,
    })
    .children(
      Icon({ color: color.accentText, name: "sparkles", size: 15 }),
      Text(h, "label")
        .style({ ...font.body, flex: 1 })
        .children(text),
      deltaKcal !== 0 &&
        Text(h, "meta", "positiveText").children(
          `${deltaKcal > 0 ? "+" : "-"}${moved}`
        )
    );
};

/** What can still be done to the whole plate, under it. */
const Whole = (
  h: Look<Message>,
  { adding, corrects }: { readonly adding: boolean; readonly corrects: boolean }
) => {
  const { language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const action = {
    alignItems: "center",
    flexDirection: "row",
    gap: space.sm,
    minHeight: 48,
    paddingRight: space.lg,
  } as const;
  const addFood = t(language, "logging.mealResult.addFood");

  return Group(h)
    .style({ marginTop: space.xs, paddingLeft: space.lg })
    .children(
      Tap(h, {
        dim: false,
        disabled: adding,
        id: "add",
        onPress: Message.PressedAdd(),
        state: { busy: adding },
      })
        .prop("accessibilityLabel", addFood)
        .style(action)
        .children(
          adding
            ? ActivityIndicator(h, { props: { color: color.accentText } })
            : Icon({
                color: color.accentText,
                name: "plus",
                size: 15,
                weight: "bold",
              }),
          Text(h, "body", "accentText").children(addFood)
        ),
      // A sentence rewrites the whole meal: the last resort, since a line is
      // corrected on the line.
      corrects &&
        Tap(h, { id: "correct", onPress: Message.PressedCorrect() })
          .style({ ...action, ...rule(h, true) })
          .children(
            Icon({ color: color.accentText, name: "pencil", size: 15 }),
            Text(h, "body", "accentText").children(
              t(language, "logging.mealResult.correct")
            )
          )
    );
};

/**
 * A meal as one sheet, the same after an analysis and in the journal: the
 * headline, then the plate with the lines still to check on top, each with its
 * one-tap answer, so checking the plate is reading it top down.
 */
export const MealPlate = Native.component({
  name: "MealPlate",
  props: Schema.Struct({
    at: PhoneTime,
    meal: DayMeal,
    /** Off when the screen already shows the photo above. */
    thumbnail: Schema.Boolean,
    /** Whether a food added in words is on its way. */
    adding: Schema.Boolean,
    /** Offers to correct the whole in a sentence. */
    corrects: Schema.Boolean,
    /** Offers to make a meal of its own of a food. */
    splits: Schema.Boolean,
    /** The foods kept as favourites. Null offers no star. */
    pinned: Schema.Array(Schema.String).pipe(Schema.NullOr),
    tip: Schema.NullOr(MealTip),
  }),
  model: Schema.Null,
  message: Message,
  events: MealPlateEvents,
  reads: { app: Ambient },
}).make({
  init: () => null,
  update: {
    Changed: ($, { edit }) => $.emit(MealPlateEvents.Edited({ edit })),
    PressedAdd: ($) => $.emit(MealPlateEvents.PressedAdd()),
    PressedCorrect: ($) => $.emit(MealPlateEvents.PressedCorrect()),
    PressedPhoto: ($) => $.emit(MealPlateEvents.PressedPhoto()),
    PressedPin: ($, { itemId }) =>
      $.emit(MealPlateEvents.PressedPin({ itemId })),
  },
  view: (h) => {
    const { app } = h.reads;
    const { space } = theme(app.scheme);
    const { adding, at, corrects, meal, pinned, splits, thumbnail, tip } =
      h.props;

    // The fat the estimate assumed is one line however many foods it takes; the
    // lines nobody could name come first.
    const assumed = Arr.filter(meal.items, ({ hidden }) => hidden);
    const seen = Arr.filter(meal.items, ({ hidden }) => !hidden);
    const settled = Arr.filter(seen, isSure);
    const unsure = Arr.filter(seen, (item) => !isSure(item));
    const removes = seen.length > 1;

    const row = (item: DayLine, divider: boolean) =>
      MealItemRow(h, {
        key: item.id,
        onEmit: {
          Edited: ({ edit }) => Message.Changed({ edit }),
          PressedPin: () => Message.PressedPin({ itemId: item.id }),
        },
        props: {
          divider,
          item,
          pinned: pinned === null ? null : Arr.contains(pinned, item.id),
          removes,
          splits,
        },
      });

    return h.view
      .style({
        gap: space.xl,
        paddingHorizontal: space.screen,
        paddingTop: space.sm,
      })
      .children(
        h.view.pipe(arrive(app)).children(Headline(h, { at, meal, thumbnail })),
        h.view
          .pipe(arrive(app, 1))
          .style({ gap: space.sm })
          .children(
            Eyebrow(h)
              .style({ marginLeft: space.lg })
              .children(t(app.language, "logging.mealResult.onThePlate")),
            Group(h)
              .style({ paddingLeft: space.lg })
              .children(
                Arr.map(unsure, (item, index) => row(item, index > 0)),
                Arr.isReadonlyArrayNonEmpty(assumed) &&
                  Cooking(h, { assumed, divider: unsure.length > 0 }),
                Arr.map(settled, (item, index) =>
                  row(item, index + unsure.length + assumed.length > 0)
                ),
                tip !== null && TipLine(h, tip)
              ),
            Whole(h, { adding, corrects })
          )
      );
  },
});
