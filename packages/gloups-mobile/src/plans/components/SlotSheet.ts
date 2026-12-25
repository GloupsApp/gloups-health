import * as Native from "@effect/ui-native/Native";
import { SavedHabits, SavedMe, stateOf } from "@gloups/client/saved";
import type { DayMeal } from "@gloups/domain/Day/Meal";
import { KitchenRunId } from "@gloups/domain/Kitchen/KitchenRun.id";
import { unasked } from "@gloups/domain/Kitchen/KitchenRun.state";
import { Idea } from "@gloups/domain/Kitchen/Wish";
import { isPaid } from "@gloups/domain/rules/billing";
import { DAY_MS, Instant } from "@gloups/domain/rules/calendar";
import { frequentMeals } from "@gloups/domain/rules/habits";
import { MealType, totalsOf } from "@gloups/domain/rules/meal";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import { isTagged } from "effect/Predicate";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { CookingLoader } from "#drawings/Cooking";
import { formatCalories, formatFreeAgain } from "#format/format";
import { applianceLabel } from "#format/kitchen";
import { t } from "#i18n/index";
import { beside } from "#kit/beside";
import { BottomSheet } from "#kit/BottomSheet";
import { Button } from "#kit/Button";
import { Chip } from "#kit/Chip";
import { DishArt } from "#kit/DishArt";
import { Group } from "#kit/Group";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { SignedIn } from "#session/components/SignedIn";

import { AskFailure, breakdownOf, KitchenRuns } from "../runs.ts";
import { accountOf } from "../sheets.ts";
import { DAY_MOMENTS } from "../week.ts";
import {
  cookingLines,
  CookingPlace,
  Footnote,
  Hairline,
  Line,
  Notice,
} from "./parts.ts";

/** The latest question for ideas, which costs a request: closing the sheet loses none. */
export const AskedIdeas = Schema.Struct({
  date: Schema.String,
  mealType: MealType,
  /** When it was asked. */
  at: Instant,
  /** Null until the question leaves. */
  run: Schema.NullOr(KitchenRunId),
  failure: Schema.NullOr(AskFailure),
});
export type AskedIdeas = typeof AskedIdeas.Type;

const Tab = Schema.Literals(["ideas", "mine"]);

const Message = UiSchema.TaggedEnum({
  PressedAsk: { again: Schema.NullOr(KitchenRunId) },
  PressedClose: {},
  PressedIdea: { idea: Idea },
  PressedMeal: { mealId: Schema.String },
  PressedMoment: { mealType: MealType },
  PressedTab: { tab: Tab },
  ToggledMoments: {},
});
type Message = typeof Message.Type;

const SlotSheetEvents = UiSchema.TaggedEnum({
  Closed: {},
  /** Ideas are wanted for this moment, under the run of `again` if it was lost. */
  Asked: { mealType: MealType, again: Schema.NullOr(KitchenRunId) },
  PickedIdea: { mealType: MealType, idea: Idea },
  /** A meal eaten before, by its name in the habits. */
  PickedMeal: { mealType: MealType, mealId: Schema.String },
});

const IDEAS = 3;
/** About how long one idea takes to write, for the bar to keep pace. */
const IDEA_MS = 12_000;
const PICTURE = 56;
/** The meals eaten most often that are offered. */
const HABITS = 4;

/** The day of the free AI, which starts at midnight UTC. */
const dayOf = (at: number): number => Math.floor(at / DAY_MS);

/** What came of a question so far. */
const answerOf = (
  { failure }: AskedIdeas,
  result: AsyncResult.AsyncResult<typeof unasked, unknown>
) => {
  const run = result.pipe(
    AsyncResult.value,
    Option.getOrElse(() => unasked)
  );
  const { parts, status } = run;
  const ideas = Arr.flatMap(parts, (part) =>
    isTagged(part, "Idea") ? [part.idea] : []
  );
  // Its answer may have been lost, and the question taken all the same.
  const lost = status === "unasked" ? failure : null;
  const writing = status === "unasked" || status === "writing";

  if (lost !== null) {
    return { cut: null, ideas, status: lost, taken: false };
  }

  if (ideas.length === 0 && !writing) {
    return {
      cut: null,
      ideas,
      status: status === "full" ? ("full" as const) : breakdownOf(run),
      taken: true,
    };
  }

  return {
    /** Why the ideas stopped before the last. */
    cut: status === "failed" ? breakdownOf(run) : null,
    ideas,
    status: writing ? ("writing" as const) : ("ready" as const),
    taken: true,
  };
};

const IdeaRow = (h: Look<Message>, idea: Idea, mealType: MealType) => {
  const { language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return Tap(h, {
    id: `idea ${idea.title}`,
    onPress: Message.PressedIdea({ idea }),
  })
    .props({
      accessibilityHint: t(language, "logging.slotSheet.planHint"),
      accessibilityLabel: t(language, "logging.slotSheet.plan", {
        title: idea.title,
      }),
    })
    .style({
      alignItems: "flex-start",
      flexDirection: "row",
      gap: space.md,
      paddingHorizontal: space.lg,
      paddingVertical: space.md,
    })
    .children(
      DishArt(h, { mealType, radius: 12, size: PICTURE, title: idea.title }),
      h.view.style({ flex: 1, gap: 2 }).children(
        Text(h, "label").children(idea.title),
        Text(h, "caption", "inkSecondary").children(
          Arr.join(
            [
              `${idea.minutes}\u00A0min`,
              ...Arr.map(
                Arr.take(idea.appliances, 1),
                applianceLabel(language)
              ),
              formatCalories(idea.totalKcal, language),
            ],
            " · "
          )
        ),
        h.view.style({ flexDirection: "row", gap: 5, marginTop: 2 }).children(
          h.view.style({ marginTop: 1 }).children(
            Icon({
              color: color.accent,
              name: "sparkles",
              size: 13,
              solid: true,
            })
          ),
          Text(h, "caption", "inkSecondary")
            .prop("numberOfLines", 3)
            .style({ flex: 1 })
            .children(idea.why)
        )
      )
    );
};

const FAILURES = {
  error: "logging.slotSheet.error",
  full: "logging.slotSheet.full",
  quota: "logging.slotSheet.quota",
  usedUp: "common.usedUp",
} as const;

const AskButton = (
  h: Look<Message>,
  {
    again,
    free,
  }: { readonly again: KitchenRunId | null; readonly free: boolean }
) => {
  const { language, scheme } = h.reads.app;

  return h.view.style({ gap: 12 }).children(
    Button(h, {
      id: "ask",
      label: t(language, "logging.slotSheet.ask"),
      onPress: Message.PressedAsk({ again }),
    }).style({ marginTop: theme(scheme).space.xs }),
    free &&
      Text(h, "caption", "inkSecondary")
        .style({ textAlign: "center" })
        .children(t(language, "logging.slotSheet.cost"))
  );
};

/** The ideas for the moment: asked on the button, shown as they are written. */
const Ideas = (
  h: Look<Message>,
  {
    asked,
    free,
    mealType,
    now,
    result,
  }: {
    readonly now: number;
    readonly asked: AskedIdeas | null;
    readonly free: boolean;
    readonly mealType: MealType;
    readonly result: Parameters<typeof answerOf>[1];
  }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);

  if (asked === null) {
    return AskButton(h, { again: null, free });
  }

  const { cut, ideas, status, taken } = answerOf(asked, result);
  const time = formatFreeAgain(now, h.reads.app);

  if (status !== "ready" && status !== "writing") {
    return h.view.style({ gap: 12 }).children(
      Notice(h)
        .style({ paddingVertical: space.md })
        .children(t(language, FAILURES[status], { time })),
      (status === "error" || status === "usedUp") &&
        AskButton(h, { again: taken ? null : asked.run, free })
    );
  }

  const waiting = status === "writing" ? Math.max(0, IDEAS - ideas.length) : 0;
  const places = Arr.map(Arr.take([0, 1, 2], waiting), (index) =>
    CookingPlace(h, { id: `idea ${index}`, index, size: PICTURE })
  );

  if (ideas.length === 0) {
    return h.view.style({ gap: space.md }).children(
      CookingLoader(h, {
        props: {
          caption: t(language, "logging.slotSheet.progress", {
            done: 0,
            total: IDEAS,
          }),
          done: 0,
          lines: cookingLines(language),
          stepMs: IDEA_MS,
          total: IDEAS,
        },
      }),
      Group(h).children(places)
    );
  }

  const more = Tap(h, {
    id: "more",
    onPress: Message.PressedAsk({ again: null }),
  })
    .prop("accessibilityLabel", t(language, "logging.slotSheet.moreLabel"))
    .style({
      alignItems: "center",
      flexDirection: "row",
      minHeight: 50,
      paddingHorizontal: space.lg,
    })
    .children(
      Text(h, "body", "accentText")
        .style({ flex: 1 })
        .children(t(language, "logging.slotSheet.more")),
      Text(h, "body", "inkSecondary").children(
        t(language, "logging.slotSheet.oneRequest")
      )
    );

  return h.scroll
    .style({ flexShrink: 1 })
    .contentContainerStyle({ gap: space.md, paddingBottom: 6 })
    .children(
      Group(h).children(
        Arr.map(ideas, (idea, index) =>
          h.view
            .key(`${index}-${idea.title}`)
            .children(
              index > 0 && Hairline(h, space.lg + PICTURE + space.md),
              IdeaRow(h, idea, mealType)
            )
        ),
        places
      ),
      cut !== null &&
        Notice(h).children(
          t(
            language,
            cut === "usedUp" ? "common.usedUp" : "logging.slotSheet.cut",
            { time }
          )
        ),
      status === "ready" && [
        // Asked the same day, they would be refused, and take these ones away.
        (cut !== "usedUp" || dayOf(now) > dayOf(asked.at)) &&
          Group(h).key("more").children(more),
        Footnote(h).children(t(language, "logging.slotSheet.pickHint")),
      ]
    );
};

/** The meals already eaten often at this moment, their figures known. */
const Habits = (
  h: Look<Message>,
  {
    mealType,
    meals,
  }: { readonly mealType: MealType; readonly meals: readonly DayMeal[] }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  // Planning a dinner, the breakfasts eaten most often are no help.
  const habits = frequentMeals(
    Arr.map(
      Arr.filter(meals, (meal) => meal.mealType === mealType),
      (meal) => ({
        id: meal.id,
        title: meal.title,
        totalKcal: totalsOf(meal).totalKcal,
      })
    ),
    HABITS
  );

  if (habits.length === 0) {
    return Text(h, "body", "inkSecondary")
      .style({ paddingVertical: 20, textAlign: "center" })
      .children(t(language, "logging.slotSheet.noHabits"));
  }

  return h.scroll
    .style({ flexShrink: 1 })
    .contentContainerStyle({ paddingBottom: 6 })
    .children(
      Group(h).children(
        Arr.map(habits, ({ id, times, title, totalKcal }, index) =>
          Tap(h, {
            id: `habit ${id}`,
            onPress: Message.PressedMeal({ mealId: id }),
          })
            .key(id)
            .prop(
              "accessibilityLabel",
              t(language, "logging.slotSheet.plan", { title })
            )
            .style({
              alignItems: "center",
              flexDirection: "row",
              gap: space.md,
              paddingLeft: space.lg,
            })
            .children(
              DishArt(h, { mealType, radius: 10, size: 44, title }),
              Line(h, index)
                .style({ minHeight: 64, paddingVertical: 10 })
                .children(
                  h.view.style({ flex: 1 }).children(
                    Text(h, "label").children(title),
                    Text(h, "caption", "inkSecondary")
                      .prop("numberOfLines", 1)
                      .children(
                        t(language, "logging.slotSheet.times", { count: times })
                      )
                  ),
                  Text(h, "label", "inkSecondary").children(
                    formatCalories(totalKcal, language)
                  )
                )
            )
        )
      )
    );
};

/** The two ways to fill the moment. */
const Tabs = (h: Look<Message>, tab: typeof Tab.Type) => {
  const { language, scheme } = h.reads.app;
  const { color } = theme(scheme);

  return h.view
    .prop("role", "tablist")
    .style({
      backgroundColor: color.track,
      borderRadius: 9,
      flexDirection: "row",
      padding: 2,
    })
    .children(
      Arr.map(Tab.literals, (one) =>
        Tap(h, {
          hitSlop: { bottom: 6, top: 6 },
          id: one,
          onPress: Message.PressedTab({ tab: one }),
          state: { selected: tab === one },
        })
          .key(one)
          .props({
            accessibilityLabel: t(language, `logging.slotSheet.tabs.${one}`),
            role: "tab",
          })
          .style({
            alignItems: "center",
            borderRadius: 7,
            flex: 1,
            justifyContent: "center",
            minHeight: 32,
            ...(tab === one && {
              backgroundColor: color.card,
              shadowColor: "#000000",
              shadowOffset: { height: 1, width: 0 },
              shadowOpacity: 0.12,
              shadowRadius: 4,
            }),
          })
          .children(
            Text(h, "meta")
              .prop("maxFontSizeMultiplier", 1.4)
              .children(t(language, `logging.slotSheet.tabs.${one}`))
          )
      )
    );
};

/**
 * One moment of the week, filled one of two ways: three ideas sized for that
 * meal's part of the day, or a meal already eaten often, whose figures are
 * known. Asking for ideas costs a question of the week, so it waits for the
 * button. Whoever draws it asks, and takes it away on any event but `Asked`.
 */
export const SlotSheet = Native.component({
  name: "SlotSheet",
  props: Schema.Struct({
    date: Schema.String,
    /** The day, as it is said: "tomorrow". */
    label: Schema.String,
    /** The moment it opens on. */
    initialMealType: MealType,
    asked: Schema.NullOr(AskedIdeas),
    /** The time it is, which says whether the person pays. */
    at: Instant,
  }),
  model: Schema.Struct({
    mealType: MealType,
    tab: Tab,
    /** The moment touched says which; changing it is the exception, folded away. */
    choosing: Schema.Boolean,
  }),
  message: Message,
  events: SlotSheetEvents,
  reads: { app: Ambient, person: SignedIn },
  queries: {
    answer: {
      query: KitchenRuns,
      args: ({ props }) =>
        props.asked === null || props.asked.run === null
          ? undefined
          : { run: props.asked.run },
      dropPrevious: true,
    },
    habits: {
      query: SavedHabits,
      args: ({ reads }) => ({ person: reads.person }),
    },
    me: { query: SavedMe, args: ({ reads }) => ({ person: reads.person }) },
  },
}).make({
  init: ($) => ({
    choosing: false,
    mealType: $.props.initialMealType,
    tab: "ideas",
  }),
  update: {
    PressedAsk: ($, { again }) =>
      $.emit(SlotSheetEvents.Asked({ again, mealType: $.model.mealType })),
    PressedClose: ($) => $.emit(SlotSheetEvents.Closed()),
    PressedIdea: ($, { idea }) =>
      $.emit(SlotSheetEvents.PickedIdea({ idea, mealType: $.model.mealType })),
    PressedMeal: ($, { mealId }) =>
      $.emit(
        SlotSheetEvents.PickedMeal({ mealId, mealType: $.model.mealType })
      ),
    PressedMoment: ($, { mealType }) =>
      $.evolve({ choosing: false, mealType: () => mealType }),
    PressedTab: ($, { tab }) => $.evolve({ tab: () => tab }),
    ToggledMoments: ($) => $.evolve({ choosing: (choosing) => !choosing }),
  },
  view: (h, { choosing, mealType, tab }) => {
    const { language, scheme } = h.reads.app;
    const { color, space } = theme(scheme);
    const { asked, at, date, label } = h.props;
    const { answer, habits, me } = h.queries;
    const spoken = (moment: MealType) =>
      t(language, `logging.mealMoment.spoken.${moment}`);

    const title = h.view
      .style({ alignItems: "center", gap: space.md, ...beside(h).row })
      .children(
        Heading(h, "bodyStrong")
          .style({ flexShrink: 1 })
          .children(`${spoken(mealType)}, ${label}`),
        Tap(h, {
          id: "moments",
          onPress: Message.ToggledMoments(),
          state: { expanded: choosing },
        })
          .prop(
            "accessibilityLabel",
            t(language, "logging.slotSheet.changeMomentLabel")
          )
          .style({ justifyContent: "center", minHeight: 44 })
          .children(
            Text(h, "body", "accentText").children(
              t(language, "logging.slotSheet.changeMoment")
            )
          )
      );

    const moments = h.view
      .style({ flexDirection: "row", flexWrap: "wrap", gap: 7 })
      .children(
        Arr.map(DAY_MOMENTS, (moment) =>
          Chip(h, {
            id: moment,
            label: spoken(moment),
            on: moment === mealType,
            onPress: Message.PressedMoment({ mealType: moment }),
          }).key(moment)
        )
      );

    return BottomSheet(h, {
      background: color.background,
      children: [
        choosing && moments,
        Tabs(h, tab),
        tab === "ideas"
          ? Ideas(h, {
              asked:
                asked?.date === date && asked.mealType === mealType
                  ? asked
                  : null,
              free: accountOf(me).pipe(
                Option.exists(({ plan }) => !isPaid(plan, at))
              ),
              mealType,
              now: at,
              result: answer,
            })
          : Habits(h, {
              mealType,
              meals: stateOf(habits).pipe(
                Option.match({ onNone: () => [], onSome: ({ meals }) => meals })
              ),
            }),
      ],
      maxHeight: "84%",
      onClose: Message.PressedClose(),
      title,
    });
  },
});
