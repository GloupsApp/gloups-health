import { Pressable } from "@effect/ui-native/kit/Pressable";
import { RefreshControl } from "@effect/ui-native/kit/RefreshControl";
import * as Native from "@effect/ui-native/Native";
import {
  SavedCooking,
  SavedDay,
  SavedHabits,
  SavedShopping,
} from "@gloups/client/saved";
import { Keep, Waiting } from "@gloups/client/waiting";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { currentAt } from "@gloups/domain/Kitchen/Cooking.state";
import type { CookingSession } from "@gloups/domain/Kitchen/CookingSession";
import { Slot } from "@gloups/domain/Kitchen/CookingSession";
import { KitchenRunId } from "@gloups/domain/Kitchen/KitchenRun.id";
import { StartOver } from "@gloups/domain/Kitchen/StartOver.command";
import { Idea } from "@gloups/domain/Kitchen/Wish";
import { MealType } from "@gloups/domain/rules/meal";
import { PlannedMeal } from "@gloups/domain/rules/planned";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { CoachButton } from "#cards/CoachButton";
import { plannedLabel } from "#cards/planned";
import { PlannedSheet } from "#cards/PlannedSheet";
import { formatMealType } from "#format/format";
import { formatDay } from "#format/progress-format";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { DishArt } from "#kit/DishArt";
import { Icon, type IconName } from "#kit/Icon";
import { Scroll } from "#kit/Scroll";
import { Tap } from "#kit/Tap";
import { Eyebrow, Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { boxCount } from "#plans/batch";
import { EatPlan, layer, Tell } from "#plans/commands";
import { Card, confirm, sayTrouble, Unreached } from "#plans/components/parts";
import { AskedIdeas, SlotSheet } from "#plans/components/SlotSheet";
import { planHabit, planIdea, stockUp, unplan } from "#plans/planning";
import { AskFailure, AskForMeals } from "#plans/runs";
import {
  type DayRead,
  daysOf,
  isUnreached,
  shoppingOf,
  stateOf,
  toBuy,
} from "#plans/sheets";
import { DAY_MOMENTS, dayLabel, weekdayOf, weekFrom } from "#plans/week";
import { SignedIn } from "#session/components/SignedIn";
import { PhoneTime, ticking } from "#sync/clock";

import { AppRoute } from "../../routes.ts";

/** The slot a day's "add" opens on: the main meals first, the dessert last. */
const FIRST_OPEN: readonly MealType[] = [
  "lunch",
  "dinner",
  "breakfast",
  "snack",
];

/** From Sunday, as `weekdayOf` counts. */
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

const Message = UiSchema.TaggedEnum({
  ToldNow: { now: PhoneTime },
  PulledToRefresh: {},
  PressedWeek: {},
  PressedGroceries: {},
  PressedSession: {},
  PressedStartOver: {},
  AnsweredStartOver: { sure: Schema.Boolean },
  PressedAdd: { slot: Slot },
  ClosedSlot: {},
  AskedIdeas: { mealType: MealType, again: Schema.NullOr(KitchenRunId) },
  /** `ask` counts the questions: only the reply to the latest is listened to. */
  BeganIdeas: { ask: Schema.Int, run: KitchenRunId },
  LostIdeas: { ask: Schema.Int, run: KitchenRunId, reason: AskFailure },
  PickedIdea: { mealType: MealType, idea: Idea },
  PickedMeal: { mealType: MealType, mealId: Schema.String },
  PressedPlan: { slot: Slot },
  ClosedPlan: {},
  Shopped: { date: Schema.String, plan: PlannedMeal },
  Ate: { date: Schema.String, plan: PlannedMeal },
  Removed: { date: Schema.String, plan: PlannedMeal },
  Changed: { slot: Slot },
  SheetGone: { slot: Slot },
  /** A gesture went through, or did not. */
  Ended: { trouble: Schema.NullOr(Schema.Literals(["server", "unknown"])) },
});
type Message = typeof Message.Type;

const went = () => Message.Ended({ trouble: null });
const kept = Command.match({
  onFailure: () => Message.Ended({ trouble: "unknown" }),
  onSuccess: went,
});

const Refresh = Command.make("Kitchen.refresh", {}, () =>
  Effect.all(
    [
      SavedDay.invalidate(),
      SavedShopping.invalidate(),
      SavedCooking.invalidate(),
      SavedHabits.invalidate(),
    ],
    { concurrency: "unbounded", discard: true }
  )
);

/**
 * iOS shows no sheet while another still slides away, and a sheet that is taken
 * off the screen does not say when it has gone.
 */
const SHEET_GOES = "600 millis";
const WaitForSheet = Command.make(
  "Kitchen.waitForSheet",
  { args: { slot: Slot } },
  ({ slot }) => Effect.as(Effect.sleep(SHEET_GOES), Message.SheetGone({ slot }))
);

interface Day extends DayRead {
  readonly label: string;
  /** Planned and not eaten yet, in the order of the day. */
  readonly plans: readonly PlannedMeal[];
}

/** The day of the month, as it is read: "9". */
const dayNumber = (date: string): string => String(Number(Str.slice(8)(date)));

const inOrder = Order.mapInput(Num.Order, ({ mealType }: PlannedMeal) =>
  DAY_MOMENTS.indexOf(mealType)
);

const uneaten = ({ day }: DayRead): readonly PlannedMeal[] =>
  Arr.sort(
    Arr.filter(day.plans, ({ doneMealId }) => doneMealId === null),
    inOrder
  );

/** The first moment with nothing planned, nor eaten already. */
const firstOpen = ({ day, plans }: Day): MealType =>
  Arr.findFirst(
    FIRST_OPEN,
    (moment) =>
      !Arr.some([...plans, ...day.meals], ({ mealType }) => mealType === moment)
  ).pipe(Option.getOrElse((): MealType => "dinner"));

/** A row of a group, which lights up under the finger. */
const RowTap = (
  h: Look<Message>,
  { label, onPress }: { readonly label: string; readonly onPress: Message }
) =>
  Pressable(h, {
    onPress,
    props: {
      pressedStyle: {
        backgroundColor: theme(h.reads.app.scheme).color.surface,
      },
    },
  }).props({ accessibilityLabel: label, accessible: true, role: "button" });

/** One of the week's tools: a white symbol on a coloured square, two lines, a chevron. */
const ToolRow = (
  h: Look<Message>,
  {
    detail,
    icon,
    label,
    last,
    onPress,
    spoken,
  }: {
    readonly icon: IconName;
    readonly label: string;
    readonly detail: string;
    readonly spoken: string;
    readonly last: boolean;
    readonly onPress: Message;
  }
) => {
  const { hairline, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return RowTap(h, { label: `${spoken}, ${detail}`, onPress })
    .style({
      alignItems: "center",
      flexDirection: "row",
      gap: space.md,
      paddingLeft: space.lg,
    })
    .children(
      h.view
        .style({
          alignItems: "center",
          backgroundColor: color.accent,
          borderCurve: "continuous",
          borderRadius: 7,
          height: 30,
          justifyContent: "center",
          width: 30,
        })
        .children(
          Icon({
            color: color.onPrimary,
            name: icon,
            size: 17,
            solid: true,
            weight: "semibold",
          })
        ),
      h.view
        .style({
          alignItems: "center",
          borderBottomColor: color.line,
          borderBottomWidth: last ? 0 : hairline,
          flex: 1,
          flexDirection: "row",
          gap: space.sm,
          minHeight: 58,
          paddingRight: space.lg,
          paddingVertical: space.sm,
        })
        .children(
          h.view
            .style({ flex: 1 })
            .children(
              Text(h, "body").children(label),
              Text(h, "caption", "inkSecondary")
                .prop("numberOfLines", 1)
                .children(detail)
            ),
          Icon({
            color: color.inkTertiary,
            name: "chevron",
            size: 14,
            weight: "bold",
          })
        )
    );
};

/** A day of the list: its planned meals, or a row to add one. A day with room left keeps a plus. */
const DayRows = (
  h: Look<Message>,
  { day, last }: { readonly day: Day; readonly last: boolean }
) => {
  const { hairline, language, scheme } = h.reads.app;
  const { color, font, space } = theme(scheme);
  const { date, label, plans } = day;
  const weekday = WEEKDAYS[weekdayOf(date)] ?? "sun";
  const add = Message.PressedAdd({ slot: { date, mealType: firstOpen(day) } });
  const planFor = t(language, "planning.cuisine.planFor", { day: label });

  // The column keeps its width, so past this size "Wed" would break in two.
  const name = Text(h, "meta")
    .props({ maxFontSizeMultiplier: 1.2, numberOfLines: 1 })
    .style({ width: 56 })
    .children(
      t(language, `planning.cuisine.shortDays.${weekday}`),
      h.text
        .style({ ...font.body, color: color.inkSecondary })
        .children(`\u00A0${dayNumber(date)}`)
    );

  const line = (isEnd: boolean) =>
    ({
      alignItems: "center",
      borderBottomColor: color.line,
      borderBottomWidth: last && isEnd ? 0 : hairline,
      flexDirection: "row",
      marginLeft: space.lg,
      minHeight: 52,
    }) as const;

  if (plans.length === 0) {
    return RowTap(h, { label: planFor, onPress: add })
      .style(line(true))
      .children(
        name,
        Icon({
          color: color.accentText,
          name: "plus",
          size: 15,
          weight: "semibold",
        }),
        Text(h, "body", "inkSecondary")
          .style({ marginLeft: 6 })
          .children(t(language, "planning.cuisine.plan"))
      );
  }

  const hasRoom = plans.length < DAY_MOMENTS.length;

  return Arr.map(plans, ({ batchId, mealType, title }, index) => {
    const isEnd = index === plans.length - 1;
    const addsHere = hasRoom && isEnd;
    const moment = formatMealType(mealType, language);

    return h.view
      .key(mealType)
      .style(line(isEnd))
      .children(
        RowTap(h, {
          label: `${label}, ${plannedLabel(mealType, language)}, ${title}`,
          onPress: Message.PressedPlan({ slot: { date, mealType } }),
        })
          .style({
            alignItems: "center",
            alignSelf: "stretch",
            flex: 1,
            flexDirection: "row",
            gap: 10,
            paddingRight: addsHere ? 0 : space.lg,
          })
          .children(
            index === 0 ? name : h.view.style({ width: 56 }),
            DishArt(h, { mealType, radius: 7, size: 30, title }),
            h.view.style({ flex: 1 }).children(
              Text(h, "label").prop("numberOfLines", 1).children(title),
              Text(h, "caption", "inkSecondary")
                .prop("numberOfLines", 1)
                .children(
                  batchId === null
                    ? moment
                    : `${moment} · ${t(language, "planning.cuisine.batchTag")}`
                )
            )
          ),
        addsHere &&
          Tap(h, { id: `add ${date}`, onPress: add })
            .prop("accessibilityLabel", planFor)
            .style({
              alignItems: "center",
              height: 44,
              justifyContent: "center",
              marginRight: 6,
              width: 44,
            })
            .children(
              Icon({
                color: color.accentText,
                name: "plus",
                size: 17,
                weight: "bold",
              })
            )
      );
  });
};

/** The seven days at a glance, those with a meal under a dot. The list says the same, so a screen reader skips it. */
const Strip = (h: Look<Message>, days: readonly Day[]) => {
  const { language, scheme } = h.reads.app;
  const { color, font } = theme(scheme);

  return h.view
    .props({
      accessibilityElementsHidden: true,
      importantForAccessibility: "no-hide-descendants",
    })
    .style({ flexDirection: "row", marginTop: 14 })
    .children(
      Arr.map(days, ({ date, plans }, index) =>
        h.view
          .key(date)
          .style({ alignItems: "center", flex: 1, gap: 4 })
          .children(
            h.text
              .style({
                ...font.bodyBold,
                color: color.inkSecondary,
                fontSize: 11,
                lineHeight: 13,
              })
              .children(
                t(
                  language,
                  `planning.cuisine.letters.${WEEKDAYS[weekdayOf(date)] ?? "sun"}`
                )
              ),
            Text(h, "label", index === 0 ? "accentText" : "ink").children(
              dayNumber(date)
            ),
            h.view.style({
              backgroundColor: plans.length > 0 ? color.accent : "transparent",
              borderRadius: 3,
              height: 5,
              width: 5,
            })
          )
      )
    );
};

const Week = (h: Look<Message>, days: readonly Day[]) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const count = Num.sumAll(Arr.map(days, ({ plans }) => plans.length));

  return Card(h)
    .style({ marginTop: 12, padding: space.lg })
    .children(
      h.view
        .style({
          alignItems: "baseline",
          columnGap: space.sm,
          flexDirection: "row",
          flexWrap: "wrap",
          justifyContent: "space-between",
        })
        .children(
          Heading(h, "bodyStrong").children(
            t(language, "planning.cuisine.week.title")
          ),
          Text(h, "caption", "inkSecondary").children(
            count === 0
              ? t(language, "planning.cuisine.week.nothingPlanned")
              : t(language, "planning.cuisine.week.planned", { count })
          )
        ),
      Strip(h, days),
      Button(h, {
        id: "week",
        label:
          count === 0
            ? t(language, "planning.cuisine.week.prepare")
            : t(language, "planning.cuisine.week.complete"),
        onPress: Message.PressedWeek(),
      }).style({ marginTop: 14 }),
      count > 0 &&
        Tap(h, { id: "startOver", onPress: Message.PressedStartOver() })
          .prop(
            "accessibilityLabel",
            t(language, "planning.cuisine.week.startOverA11y")
          )
          .style({
            alignItems: "center",
            justifyContent: "center",
            marginBottom: -space.sm,
            minHeight: 44,
          })
          .children(
            Text(h, "meta", "inkSecondary").children(
              t(language, "planning.cuisine.week.startOver")
            )
          )
    );
};

const Tools = (
  h: Look<Message>,
  {
    left,
    session,
    today,
  }: {
    readonly left: number;
    readonly session: CookingSession | null;
    readonly today: string;
  }
) => {
  const { app } = h.reads;
  const { language } = app;

  return Card(h)
    .style({ marginTop: 12 })
    .children(
      ToolRow(h, {
        detail:
          left === 0
            ? t(language, "planning.cuisine.groceries.nothing")
            : t(language, "planning.cuisine.groceries.toGet", { count: left }),
        icon: "cart",
        label: t(language, "planning.cuisine.groceries.label"),
        last: session === null,
        onPress: Message.PressedGroceries(),
        spoken: t(language, "planning.cuisine.groceries.a11y"),
      }),
      session !== null &&
        ToolRow(h, {
          detail: t(language, "planning.cuisine.batch.detail", {
            boxes: boxCount(session),
            when: Arr.contains(weekFrom(today), session.cookDate)
              ? dayLabel(session.cookDate, { ...app, today })
              : t(language, "planning.cuisine.batch.thisWeek"),
          }),
          icon: "pan",
          label: t(language, "planning.cuisine.batch.label"),
          last: true,
          onPress: Message.PressedSession(),
          spoken: t(language, "planning.cuisine.batch.a11y"),
        })
    );
};

/**
 * The week ahead, day by day. It fills all at once, day by day or in one batch
 * session, or slot by slot: every slot opens the same sheet.
 */
const KitchenTabNoDeps = Native.component({
  name: "KitchenTab",
  model: Schema.Struct({
    /** Null until the clock is read. */
    now: Schema.NullOr(PhoneTime),
    /** The moment being filled. */
    slot: Schema.NullOr(Slot),
    /** The planned meal looked at. */
    open: Schema.NullOr(Slot),
    ideas: Schema.NullOr(AskedIdeas),
    /** How many times ideas were asked for. */
    asks: Schema.Int,
  }),
  message: Message,
  reads: { app: Ambient, person: SignedIn },
  queries: {
    cooking: {
      query: SavedCooking,
      args: ({ reads }) => ({ person: reads.person }),
    },
    days: {
      queryMany: SavedDay,
      args: ({ model, reads }) =>
        model.now === null
          ? []
          : Arr.map(weekFrom(model.now.date), (date) => ({
              day: dayOf(reads.person, date),
            })),
    },
    habits: {
      query: SavedHabits,
      args: ({ reads }) => ({ person: reads.person }),
    },
    outbox: { query: Waiting, args: () => ({}) },
    shopping: {
      query: SavedShopping,
      args: ({ reads }) => ({ person: reads.person }),
    },
  },
}).make({
  init: () => ({ asks: 0, ideas: null, now: null, open: null, slot: null }),
  subscriptions: () => [ticking((now) => Message.ToldNow({ now }))],
  update: {
    AnsweredStartOver: ($, { sure }) => {
      const { person } = $.reads;
      const { now } = $.model;

      return sure && now !== null
        ? $.run(
            Tell.make({
              said: StartOver.make({
                days: Arr.map(weekFrom(now.date), (date) =>
                  dayOf(person, date)
                ),
                person,
              }),
            }).pipe(
              Command.match({
                onFailure: () => Message.Ended({ trouble: "server" }),
                onSuccess: went,
              })
            )
          )
        : $.model;
    },
    AskedIdeas: ($, { again, mealType }) => {
      const { slot } = $.model;

      if (slot === null) {
        return $.model;
      }

      const asked = { ...slot, mealType };
      const ask = $.model.asks + 1;

      return $.evolve({
        asks: ask,
        ideas: () => ({ ...asked, failure: null, run: null }),
      }).run(
        AskForMeals.make({
          again,
          language: $.reads.app.language,
          person: $.reads.person,
          wish: { _tag: "Ideas", ...asked },
        }).pipe(
          Command.match({
            onFailure: ({ reason, run }) =>
              Message.LostIdeas({ ask, reason, run }),
            onSuccess: (run) => Message.BeganIdeas({ ask, run }),
          })
        )
      );
    },
    Ate: ($, { date, plan }) =>
      $.evolve({ open: () => null }).run(
        EatPlan.make({ date, person: $.reads.person, plan }).pipe(kept)
      ),
    BeganIdeas: ($, { ask, run }) =>
      ask === $.model.asks
        ? $.evolve({
            ideas: (ideas) => (ideas === null ? null : { ...ideas, run }),
          })
        : $.model,
    Changed: ($, { slot }) =>
      $.evolve({ open: () => null }).run(WaitForSheet.make({ slot })),
    ClosedPlan: ($) => $.evolve({ open: () => null }),
    ClosedSlot: ($) => $.evolve({ slot: () => null }),
    Ended: ($, { trouble }) =>
      trouble === null
        ? $.model
        : $.run(sayTrouble($.reads.app.language, trouble)),
    LostIdeas: ($, { ask, reason, run }) =>
      ask === $.model.asks
        ? $.evolve({
            ideas: (ideas) =>
              ideas === null ? null : { ...ideas, failure: reason, run },
          })
        : $.model,
    PickedIdea: ($, { idea, mealType }) => {
      const { slot } = $.model;
      const { person } = $.reads;

      return slot === null
        ? $.model
        : $.evolve({ slot: () => null }).run(
            Keep.make({
              drafts: planIdea({ ...slot, idea, mealType, person }),
            }).pipe(kept)
          );
    },
    PickedMeal: ($, { mealId, mealType }) => {
      const { slot } = $.model;
      const { person } = $.reads;
      const meal = stateOf($.queries.habits).pipe(
        Option.flatMap(({ meals }) =>
          Arr.findFirst(meals, ({ id }) => id === mealId)
        ),
        Option.getOrNull
      );

      return slot === null || meal === null
        ? $.model
        : $.evolve({ slot: () => null }).run(
            Keep.make({
              drafts: planHabit({ ...slot, meal, mealType, person }),
            }).pipe(kept)
          );
    },
    PressedAdd: ($, { slot }) => $.evolve({ slot: () => slot }),
    PressedGroceries: ($) =>
      $.run(AppRoute.Courses.push().pipe(Command.asNoop)),
    PressedPlan: ($, { slot }) => $.evolve({ open: () => slot }),
    PressedSession: ($) =>
      $.run(AppRoute.BatchSession.push().pipe(Command.asNoop)),
    PressedStartOver: ($) => {
      const { language } = $.reads.app;

      return $.run(
        confirm({
          confirm: t(language, "planning.cuisine.startOverAlert.clear"),
          keep: t(language, "planning.cuisine.startOverAlert.keep"),
          message: t(language, "planning.cuisine.startOverAlert.message"),
          title: t(language, "planning.cuisine.startOverAlert.title"),
        }).pipe(
          Command.map((pressed) =>
            Message.AnsweredStartOver({
              sure: Result.getOrUndefined(pressed) === "confirm",
            })
          )
        )
      );
    },
    PressedWeek: ($) => $.run(AppRoute.Week.push().pipe(Command.asNoop)),
    PulledToRefresh: ($) => $.run(Refresh.make({}).pipe(Command.asNoop)),
    Removed: ($, { date, plan }) =>
      $.evolve({ open: () => null }).run(
        Keep.make({
          drafts: unplan({
            date,
            mealType: plan.mealType,
            person: $.reads.person,
            plan,
          }),
        }).pipe(kept)
      ),
    SheetGone: ($, { slot }) => $.evolve({ slot: () => slot }),
    Shopped: ($, { date, plan }) =>
      $.evolve({ open: () => null }).run(
        Keep.make({
          drafts: [
            stockUp({
              date,
              mealType: plan.mealType,
              person: $.reads.person,
              plan,
            }),
          ],
        }).pipe(kept)
      ),
    ToldNow: ($, { now }) => $.evolve({ now: () => now }),
  },
  view: (h, { ideas, now, open, slot }) => {
    const { app, person } = h.reads;
    const { language, scheme } = app;
    const { color, space } = theme(scheme);

    if (now === null) {
      return h.view.style({ flex: 1 }).children(Scroll(h));
    }

    const { cooking, days: read, outbox, shopping } = h.queries;
    const today = now.date;
    const days = Arr.map(daysOf({ days: read, outbox }), (one): Day => ({
      ...one,
      label: dayLabel(one.date, { ...app, today }),
      plans: uneaten(one),
    }));
    const session = stateOf(cooking).pipe(
      Option.map((state) => currentAt({ cooking: state, now: now.now })),
      Option.getOrNull
    );
    const planned =
      open === null
        ? null
        : Arr.findFirst(days, ({ date }) => date === open.date).pipe(
            Option.flatMap(({ plans }) =>
              Arr.findFirst(plans, ({ mealType }) => mealType === open.mealType)
            ),
            Option.getOrNull
          );

    // The scroll has the colour: one on the view around it would keep iOS from
    // finding the scroll, which shrinks the tab bar.
    return h.view.style({ flex: 1 }).children(
      Scroll(h).children(
        RefreshControl(h)
          .refreshing(false)
          .style({ colors: [color.accent], tintColor: color.accent })
          .on("refresh", Message.PulledToRefresh()),
        h.view
          .style({
            alignItems: "center",
            flexDirection: "row",
            gap: space.sm,
          })
          .children(
            Heading(h, "title")
              .props({
                adjustsFontSizeToFit: true,
                minimumFontScale: 0.6,
                numberOfLines: 1,
              })
              .style({ flex: 1 })
              .children(t(language, "planning.cuisine.title")),
            CoachButton(h, {})
          ),
        Arr.some(read, ({ result }) => isUnreached(result)) &&
          h.view
            .style({ marginTop: 12 })
            .children(Unreached(h, { onRetry: Message.PulledToRefresh() })),
        Week(h, days),
        Tools(h, {
          left: toBuy(shoppingOf({ outbox, person, shopping })),
          session,
          today,
        }),
        Eyebrow(h)
          .style({
            marginBottom: 6,
            marginTop: 22,
            paddingHorizontal: space.lg,
          })
          .children(
            t(language, "planning.cuisine.week.weekOf", {
              day: formatDay(today, { language, now: now.now }),
            })
          ),
        Card(h).children(
          Arr.map(days, (day, index) =>
            h.view
              .key(day.date)
              .children(DayRows(h, { day, last: index === days.length - 1 }))
          )
        )
      ),
      slot !== null &&
        SlotSheet(h, {
          onEmit: {
            Asked: (asked) => Message.AskedIdeas(asked),
            Closed: () => Message.ClosedSlot(),
            PickedIdea: (picked) => Message.PickedIdea(picked),
            PickedMeal: (picked) => Message.PickedMeal(picked),
          },
          props: {
            asked: ideas,
            at: now.now,
            date: slot.date,
            initialMealType: slot.mealType,
            label: dayLabel(slot.date, { ...app, today }),
          },
        }),
      open !== null &&
        planned !== null &&
        PlannedSheet(h, {
          onEmit: {
            Ate: () => Message.Ate({ date: open.date, plan: planned }),
            Changed: () => Message.Changed({ slot: open }),
            Closed: () => Message.ClosedPlan(),
            Removed: () => Message.Removed({ date: open.date, plan: planned }),
            Shopped: () => Message.Shopped({ date: open.date, plan: planned }),
          },
          props: {
            changes: true,
            date: open.date,
            meal: planned,
            shops: true,
          },
        })
    );
  },
});

export const KitchenTab = KitchenTabNoDeps.pipe(Component.provide(layer));
