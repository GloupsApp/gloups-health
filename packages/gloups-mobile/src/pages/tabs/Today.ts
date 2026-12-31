import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";
import { RefreshControl } from "@effect/ui-native/kit/RefreshControl";
import { VirtualList } from "@effect/ui-native/kit/VirtualList";
import * as Native from "@effect/ui-native/Native";
import { GloupsUI } from "@gloups/client/GloupsUI";
import { SavedDay, SavedHabits, stateOf } from "@gloups/client/saved";
import { Keep } from "@gloups/client/waiting";
import { Draft } from "@gloups/client/Write";
import { dateOf, DayId, dayOf } from "@gloups/domain/Day/Day.id";
import { NoteFast } from "@gloups/domain/Day/NoteFast.command";
import { NoteHunger } from "@gloups/domain/Day/NoteHunger.command";
import { RemovePlan } from "@gloups/domain/Day/RemovePlan.command";
import { PastDayMeal } from "@gloups/domain/Journal/Habits.state";
import type { PersonId } from "@gloups/domain/Person.id";
import { pendingReview } from "@gloups/domain/rules/body";
import { localHour } from "@gloups/domain/rules/calendar";
import { MealType } from "@gloups/domain/rules/meal";
import { dishOf, PlannedMeal } from "@gloups/domain/rules/planned";
import * as Arr from "effect/Array";
import * as Equal from "effect/Equal";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient, type Surroundings } from "#ambient/components/Ambient";
import { ExpectingNote } from "#cards/ExpectingNote";
import { layer as dayCommands, Refresh } from "#days/commands";
import { Banner } from "#days/components/Banner";
import { BudgetNotice } from "#days/components/BudgetNotice";
import { CalorieRing } from "#days/components/CalorieRing";
import { EveningOffer } from "#days/components/EveningOffer";
import { Late } from "#days/components/Late";
import { Nothing } from "#days/components/Nothing";
import { pastRows, PastRowView, sizeOf } from "#days/components/PastRows";
import { QuotaLink } from "#days/components/QuotaLink";
import { PAGE, ScrollTo } from "#days/components/scroll-to";
import {
  BAR,
  TITLE_GONE,
  TodayBar,
  TodaySkeleton,
  TodayTitle,
} from "#days/components/TodayHead";
import { TodayMoments } from "#days/components/TodayMoments";
import { StaleBanner, TodayTrouble } from "#days/components/Trouble";
import { WaitingBanners } from "#days/components/WaitingBanners";
import {
  personal,
  readDay,
  sheetOf,
  type ShownDay,
  type Trouble,
} from "#days/day";
import { isEveningOpen, todayMoments } from "#days/moments";
import {
  canLoadMore,
  dayLabel,
  emptyJournal,
  journalOf,
  objectiveOf,
  touchedSince,
} from "#days/past";
import { usualMeals } from "#days/usual";
import { t } from "#i18n/index";
import { makeRoom } from "#kit/motion";
import { Scroll } from "#kit/Scroll";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { Toasts, ToastsMessage } from "#kit/Toasts";
import { LogKnown, Told } from "#meals/log-known";
import { answers } from "#meals/saved";
import { again } from "#meals/usual";
import { EatPlan, EatPlanLive } from "#plans/commands";
import { RemindersOffer } from "#reminders/components/RemindersOffer";
import { SignedIn } from "#session/components/SignedIn";
import { PhoneTime, ticking } from "#sync/clock";
import { HealthReadAt } from "#sync/HealthSync";

import { PlannedSheet } from "../../cards/PlannedSheet.ts";
import { AppRoute } from "../../routes.ts";

const TodayTabEvents = UiSchema.TaggedEnum({
  /** The day's plan is in the kitchen tab. */
  OpenedKitchen: {},
});

const Message = UiSchema.TaggedEnum({
  Ticked: { time: PhoneTime },
  /** The day, or what waits over it, has something new. */
  Changed: {},
  Compacted: { compact: Schema.Boolean, furthest: Schema.Finite },
  PlacedMeals: { y: Schema.Finite },
  NearedEnd: {},
  Pulled: {},
  Refreshed: {},
  PressedRetry: {},
  PressedMeals: {},
  PressedTop: {},
  PressedEvening: {},
  OpenedDay: { date: Schema.String },
  OpenedMeal: { date: Schema.String, id: Schema.String },
  OpenedReading: { mealId: Schema.String },
  AddedTo: { date: Schema.String },
  OpenedPlan: { mealType: MealType },
  ClosedPlan: {},
  AtePlan: { day: DayId, plan: PlannedMeal },
  PressedUsual: { meal: PastDayMeal },
  Repeated: { told: Told },
  NotRepeated: { title: Schema.String },
  /** Something said of the day, to be kept. */
  Wrote: { draft: Draft },
  Written: {},
  NotWritten: {},
});

type Message = typeof Message.Type;

const Model = Schema.Struct({
  time: Schema.NullOr(PhoneTime),
  /** What the day held the last time it changed, null before it was read. */
  held: Schema.String.pipe(Schema.Array, Schema.NullOr),
  /** Whether the day's first meals are in place: a later one just appears. */
  arrived: Schema.Boolean,
  /** The days this phone wrote to since the tab was drawn. */
  touched: Schema.Array(DayId),
  /** Whether the large title has scrolled away. */
  compact: Schema.Boolean,
  /** How far the page could scroll as the title left. */
  furthest: Schema.Finite,
  /** Where the meals start on the page. */
  mealsAt: Schema.Finite,
  refreshing: Schema.Boolean,
  /** The moment whose planned meal is open. */
  plan: Schema.NullOr(MealType),
  /** Whether a usual meal is on its way: one goes at a time. */
  repeating: Schema.Boolean,
});

/** How many rows before the last one the days before are asked for. */
const AHEAD = 40;

/** The top of the page: iOS counts from below the clock. */
const topOf = ({ insets, os }: Surroundings) => (os === "ios" ? insets.top : 0);

const written = Command.match({
  onFailure: () => Message.NotWritten(),
  onSuccess: () => Message.Written(),
});

interface Shown {
  readonly model: typeof Model.Type;
  readonly person: PersonId;
  readonly shown: ShownDay;
  readonly time: PhoneTime;
  readonly awaited: Trouble | null;
  readonly trouble: Trouble | null;
  /** The person's latest meals, latest first. */
  readonly habits: readonly PastDayMeal[];
  readonly onScreen: boolean;
  /** Whether there are days before this one. */
  readonly isReturning: boolean;
  /** When Health was last read, null if it never was. */
  readonly readAt: number | null;
}

/** All of today, over the days before it. */
const Head = (
  h: Look<Message>,
  {
    awaited,
    habits,
    isReturning,
    model: { arrived, plan: opened },
    onScreen,
    person,
    readAt,
    shown: { body, day, entries, summary },
    time: { date, now, zone },
    trouble,
  }: Shown
) => {
  const { space } = theme(h.reads.app.scheme);
  const id = dayOf(person, date);
  const hour = localHour(now, zone);
  const review = pendingReview(body.reviews);
  const moments = todayMoments({
    hour,
    readings: day.reading,
    returning: isReturning || Arr.some(habits, (meal) => meal.date !== date),
    skipped: body.profile?.skippedMoments ?? [],
    summary,
    timeZone: zone,
    usual: usualMeals({ meals: habits, summary, today: date }),
  });
  const plan = Arr.findFirst(
    summary.planned,
    ({ mealType }) => mealType === opened
  );

  return h.view.style({ paddingTop: space.sm }).children(
    TodayTitle(h, { now }),
    trouble !== null && StaleBanner(h, trouble),
    awaited !== null &&
      Late(h, {
        view: ({ late }) => h.view.children(late && StaleBanner(h, awaited)),
      }),
    WaitingBanners(h, { fallback: () => h.view }),
    h.view.style({ marginTop: space.md }).children(
      CalorieRing(h, {
        fallback: () =>
          Banner(h, {
            body: t(h.reads.app.language, "home.today.trouble.unknown"),
            icon: "warning",
            title: t(h.reads.app.language, "home.ring.goal"),
          }),
        onEmit: {
          Hunger: ({ level }) =>
            Message.Wrote({
              draft: { write: NoteHunger.make({ day: id, level }) },
            }),
          Meals: () => Message.PressedMeals(),
        },
        props: { date, now, readAt, summary },
      }),
      h.view
        .style({ paddingHorizontal: space.screen })
        .children(ExpectingNote(h, body.profile))
    ),
    // Late enough for the evening to be a question, and nothing decided.
    isEveningOpen({ hour, summary }) &&
      EveningOffer(h, { onSee: Message.PressedEvening(), summary }),
    h.view
      .on("layout", ({ layout: { y } }) => Message.PlacedMeals({ y }))
      .children(
        Arr.isReadonlyArrayEmpty(moments)
          ? Nothing(h, {
              body: t(h.reads.app.language, "home.empty.body"),
              enter: true,
              size: 64,
              title: t(h.reads.app.language, "home.empty.title"),
              top: space.xxl,
            })
          : TodayMoments(h, {
              arrived,
              entries,
              moments,
              onFast: (said) =>
                Message.Wrote({
                  draft: { write: NoteFast.make({ day: id, ...said }) },
                }),
              onOpenMeal: (meal) => Message.OpenedMeal({ date, id: meal }),
              onOpenPlan: ({ mealType }) => Message.OpenedPlan({ mealType }),
              onOpenReading: (mealId) => Message.OpenedReading({ mealId }),
              onRepeat: (meal) => Message.PressedUsual({ meal }),
            })
      ),
    QuotaLink(h, { fallback: () => h.view, props: { now } }),
    Arr.isReadonlyArrayNonEmpty(summary.meals) &&
      RemindersOffer(h, { fallback: () => h.view, props: { now, onScreen } }),
    summary.adjustment !== null &&
      review !== null &&
      BudgetNotice(h, {
        fallback: () => h.view,
        key: String(review.at),
        props: { verdict: summary.adjustment },
      }),
    Option.isSome(plan) &&
      PlannedSheet(h, {
        onEmit: {
          Ate: () => Message.AtePlan({ day: id, plan: plan.value }),
          Changed: () => Message.ClosedPlan(),
          Closed: () => Message.ClosedPlan(),
          Removed: () =>
            Message.Wrote({
              draft: {
                write: RemovePlan.make({
                  day: id,
                  dish: dishOf(plan.value),
                  mealType: plan.value.mealType,
                }),
              },
            }),
          Shopped: () => Message.ClosedPlan(),
        },
        props: { date, meal: plan.value },
      })
  );
};

const TodayTabNoDeps = Native.component({
  name: "TodayTab",
  props: Schema.Struct({
    /** Whether it is looked at: neither another tab nor a screen is over it. */
    onScreen: Schema.Boolean,
  }),
  model: Model,
  message: Message,
  events: TodayTabEvents,
  queries: {
    ...personal,
    day: {
      query: SavedDay,
      args: ({ model, reads }) =>
        sheetOf({ date: model.time?.date, person: reads.person }),
      dropPrevious: true,
      onChange: () => Message.Changed(),
    },
    habits: {
      query: SavedHabits,
      args: ({ reads }) => ({ person: reads.person }),
    },
    history: {
      query: GloupsUI.MealHistory,
      args: () => ({ input: { words: null } }),
    },
    outbox: { ...personal.outbox, onChange: () => Message.Changed() },
    readAt: { query: HealthReadAt, args: () => ({}) },
    /** The search is an answer of a moment ago: these days are followed. */
    sheets: {
      queryMany: SavedDay,
      args: ({ model }) => Arr.map(model.touched, (day) => ({ day })),
    },
  },
  reads: { app: Ambient, person: SignedIn },
}).make({
  init: () => ({
    arrived: false,
    compact: false,
    furthest: 0,
    held: null,
    mealsAt: 0,
    plan: null,
    refreshing: false,
    repeating: false,
    time: null,
    touched: [],
  }),
  update: {
    AddedTo: ($, { date }) =>
      $.run(AppRoute.Camera.push({ search: { date } }).pipe(Command.asNoop)),
    AtePlan: ($, { day, plan }) =>
      $.evolve({ plan: () => null }).run(
        EatPlan.make({
          date: dateOf(day),
          person: $.reads.person,
          plan,
        }).pipe(written)
      ),
    Changed: ($) => {
      const { held, time, touched } = $.model;
      const days = touchedSince({ outbox: $.queries.outbox, touched });
      const next =
        days.length === touched.length ? $ : $.evolve({ touched: () => days });
      const { shown } =
        time === null
          ? { shown: null }
          : readDay({
              ...time,
              person: $.reads.person,
              queries: $.queries,
            });

      // Someone answers again, and may have the days before too.
      const asked =
        AsyncResult.isFailure($.queries.history) && !$.queries.day.waiting
          ? next.reset("history")
          : next;

      if (shown === null) {
        return asked;
      }

      const holds = [
        ...Arr.map(shown.day.reading, ({ id }) => `reading:${id}`),
        ...Arr.map(shown.summary.planned, ({ mealType }) => mealType),
        ...Arr.map(shown.summary.meals, ({ id }) => id),
      ];

      if (held !== null && Equal.equals(held, holds)) {
        return asked;
      }

      const changed = asked.evolve({
        arrived: (arrived) =>
          arrived || (held !== null && Arr.isReadonlyArrayNonEmpty(held)),
        held: () => holds,
      });

      // The others make room, but on the first read there are none. Native
      // would move the screen over this one too, and Android then draws no
      // spinner that appears in it.
      return held === null || !$.props.onScreen
        ? changed
        : changed.viewTransition(makeRoom($.reads.app));
    },
    ClosedPlan: ($) => $.evolve({ plan: () => null }),
    Compacted: ($, { compact, furthest }) => $.evolve({ compact, furthest }),
    NearedEnd: ($) =>
      canLoadMore($.queries.history) ? $.loadMore("history") : $.model,
    NotRepeated: ($, { title }) =>
      $.evolve({ repeating: false }).send(
        Toasts,
        ToastsMessage.Shown({
          toast: {
            message: t($.reads.app.language, "home.today.repeatFailed", {
              title,
            }),
          },
        })
      ),
    NotWritten: ($) =>
      $.send(
        Toasts,
        ToastsMessage.Shown({
          toast: {
            message: t($.reads.app.language, "home.today.trouble.unknown"),
          },
        })
      ),
    OpenedDay: ($, { date }) =>
      $.run(AppRoute.Day.push({ params: { date } }).pipe(Command.asNoop)),
    OpenedMeal: ($, { date, id }) =>
      $.run(
        AppRoute.Meal.push({ params: { id }, search: { date } }).pipe(
          Command.asNoop
        )
      ),
    OpenedPlan: ($, { mealType }) => $.evolve({ plan: () => mealType }),
    OpenedReading: ($, { mealId }) =>
      $.run(
        AppRoute.Log.push({ search: { meal: mealId } }).pipe(Command.asNoop)
      ),
    PlacedMeals: ($, { y }) => $.evolve({ mealsAt: y }),
    PressedEvening: ($) => $.emit(TodayTabEvents.OpenedKitchen()),
    PressedMeals: ($) => {
      const { compact, furthest, mealsAt } = $.model;
      const top = topOf($.reads.app);
      const { space } = theme($.reads.app.scheme);
      // Clear of the bar, which covers what is below the clock.
      const y = mealsAt - top - BAR - space.sm;

      return $.run(
        ScrollTo.make({
          y: Math.max(-top, compact ? Math.min(y, furthest) : y),
        })
      );
    },
    PressedRetry: ($) => {
      const { time } = $.model;

      return time === null
        ? $.model
        : $.reset("history").run(
            Refresh.make({ day: dayOf($.reads.person, time.date) }).pipe(
              Command.asNoop
            )
          );
    },
    PressedTop: ($) => $.run(ScrollTo.make({ y: -topOf($.reads.app) })),
    PressedUsual: ($, { meal }) =>
      $.model.repeating
        ? $.model
        : $.evolve({ repeating: true }).run(
            LogKnown.make({
              known: again(meal),
              language: $.reads.app.language,
              mealType: meal.mealType,
              online: answers($.queries.day),
              person: $.reads.person,
            }).pipe(
              Command.match({
                onFailure: () => Message.NotRepeated({ title: meal.title }),
                onSuccess: (told) => Message.Repeated({ told }),
              })
            )
          ),
    Pulled: ($) => {
      const { time } = $.model;

      return time === null
        ? $.model
        : $.evolve({ refreshing: true })
            .reset("history")
            .run(
              Refresh.make({ day: dayOf($.reads.person, time.date) }).pipe(
                Command.map(() => Message.Refreshed())
              )
            );
    },
    Refreshed: ($) => $.evolve({ refreshing: false }),
    Repeated: ($, { told }) =>
      $.evolve({ repeating: false }).send(
        Toasts,
        ToastsMessage.Shown({ toast: told })
      ),
    Ticked: ($, { time }) => {
      const before = $.model.time;
      const next = $.evolve({ time: () => time });

      // Yesterday is a past day now, which the days before did not hold.
      return before === null || before.date === time.date
        ? next
        : next
            .evolve({ arrived: false, held: () => null, plan: () => null })
            .reset("history");
    },
    Written: ($) => $.model,
    Wrote: ($, { draft }) =>
      // What was open was about the plan this takes away.
      $.evolve({ plan: () => null }).run(
        Keep.make({ drafts: [draft] }).pipe(written)
      ),
  },
  subscriptions: () => [ticking((time) => Message.Ticked({ time }))],
  view: (h, model) => {
    const { app, person } = h.reads;
    const { language, scheme } = app;
    const { color, space } = theme(scheme);
    const { compact, time } = model;
    const { awaited, shown, trouble } =
      time === null
        ? { awaited: null, shown: null, trouble: null }
        : readDay({ ...time, person, queries: h.queries });
    const past =
      shown === null
        ? emptyJournal
        : journalOf({
            entries: shown.entries,
            history: h.queries.history,
            sheets: h.queries.sheets,
          });
    // Today is above, with its goal and its ring.
    const rows = pastRows(
      Arr.filter(past.days, ({ date }) => date !== time?.date)
    );

    const page = Scroll(h)
      .ref(PAGE)
      .props({
        scrollEnabled: shown !== null,
        // Native stops a page at 0, under the clock, unless it may go past its
        // ends. Only the bar asks for the top.
        scrollToOverflowEnabled: compact,
      })
      .contentContainerStyle({ paddingHorizontal: 0 })
      .on("scroll", ({ contentHeight, height, y }) => {
        const isGone = y + topOf(app) > TITLE_GONE;

        return isGone === compact
          ? undefined
          : Message.Compacted({
              compact: isGone,
              furthest: contentHeight - height,
            });
      });

    const head = () => {
      if (time === null || shown === null) {
        // What waits on this phone is all there is to tell of the day.
        const banners = WaitingBanners(h, { fallback: () => h.view });
        const opening = h.view
          .style({ paddingTop: space.sm })
          .children(
            TodayTitle(h, { now: time === null ? null : time.now }),
            awaited !== null && banners,
            TodaySkeleton(h)
          );
        const unread = (why: Trouble) =>
          h.view.children(
            banners,
            TodayTrouble(h, { onRetry: Message.PressedRetry(), trouble: why })
          );

        if (trouble !== null) {
          return unread(trouble);
        }

        return awaited === null
          ? opening
          : h.view.children(
              Late(h, {
                view: ({ late }) => (late ? unread(awaited) : opening),
              })
            );
      }

      return Head(h, {
        awaited,
        habits: stateOf(h.queries.habits).pipe(
          Option.match({ onNone: () => [], onSome: ({ meals }) => meals })
        ),
        isReturning: Arr.isReadonlyArrayNonEmpty(rows),
        model,
        onScreen: h.props.onScreen,
        person,
        readAt: h.queries.readAt.pipe(AsyncResult.value, Option.getOrNull),
        shown,
        time,
        trouble,
      });
    };

    return h.view.style({ flex: 1 }).children(
      // One list from the first frame, and no colour on the view around it:
      // iOS shrinks the tab bar with the first scroll it finds, and a view
      // that draws would hide the list one level too deep.
      VirtualList(h, {
        onEmit: {
          Scrolled: ({ atEnd, last }) =>
            Arr.isReadonlyArrayNonEmpty(rows) &&
            (atEnd || last >= rows.length - AHEAD)
              ? Message.NearedEnd()
              : undefined,
        },
        props: {
          itemSize: 64,
          keys: Arr.map(rows, ({ key }) => key),
          overscan: 20,
          sizes: Arr.map(rows, sizeOf),
        },
        view: (list) =>
          list.list(page).children(
            RefreshControl(h)
              .refreshing(model.refreshing)
              .style({
                colors: [color.accent],
                progressViewOffset: app.os === "android" ? app.insets.top : 0,
                tintColor: color.accent,
              })
              .on("refresh", Message.Pulled()),
            head().key("head"),
            time !== null &&
              shown !== null &&
              Arr.map(list.items, (index) => {
                const row = Arr.getUnsafe(rows, index);
                const { date } = row.day;

                return list.item({
                  element: PastRowView(h, {
                    label: dayLabel({ date, language, time }),
                    objective:
                      row.kind === "name"
                        ? objectiveOf({
                            body: shown.body,
                            date,
                            now: time.now,
                          })
                        : undefined,
                    onAdd: Message.AddedTo({ date }),
                    onOpenDay: Message.OpenedDay({ date }),
                    onOpenMeal: Message.OpenedMeal({
                      date,
                      id: row.kind === "meal" ? row.meal.id : "",
                    }),
                    row,
                  }).key(row.key),
                  index,
                });
              }),
            past.isLoading &&
              ActivityIndicator(h, { props: { color: color.accent } })
                .key("loading")
                .style({ alignSelf: "center", marginTop: space.xl }),
            past.ended &&
              Arr.isReadonlyArrayNonEmpty(rows) &&
              Text(h, "caption", "inkSecondary")
                .key("end")
                .style({ marginTop: space.xl, textAlign: "center" })
                .children(t(language, "home.today.end"))
          ),
      }),
      shown !== null &&
        TodayBar(h, {
          isShown: compact,
          onTop: Message.PressedTop(),
          summary: shown.summary,
        })
    );
  },
});

/** Today, then every day before it: the journal has no bottom. */
export const TodayTab = TodayTabNoDeps.pipe(
  Component.provide(Layer.merge(dayCommands, EatPlanLive))
);
