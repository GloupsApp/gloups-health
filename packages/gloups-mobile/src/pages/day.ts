import { RefreshControl } from "@effect/ui-native/kit/RefreshControl";
import * as Native from "@effect/ui-native/Native";
import { SavedDay } from "@gloups/client/saved";
import { dayOf } from "@gloups/domain/Day/Day.id";
import {
  addDays,
  atWallClock,
  daysBetween,
} from "@gloups/domain/rules/calendar";
import * as Arr from "effect/Array";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { layer as dayCommands, Refresh } from "#days/commands";
import { DayGroup } from "#days/components/DayGroup";
import { DayTotals } from "#days/components/DayTotals";
import { Late } from "#days/components/Late";
import { ReadingRow, waitingReadings } from "#days/components/ReadingRow";
import {
  personal,
  readDay,
  sheetOf,
  type ShownDay,
  type Trouble,
} from "#days/day";
import { pastMoments } from "#days/moments";
import { formatDate } from "#i18n/format";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Glass } from "#kit/Glass";
import { Icon } from "#kit/Icon";
import { Scroll } from "#kit/Scroll";
import { Sheet } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { SignedIn } from "#session/components/SignedIn";
import { PhoneTime, ticking } from "#sync/clock";

import { AbsentMoment } from "../cards/AbsentMoment.ts";
import { cardMeal, MealCard } from "../cards/MealCard.ts";
import { AppRoute } from "../routes.ts";

const Message = UiSchema.TaggedEnum({
  Ticked: { time: PhoneTime },
  PressedClose: {},
  PressedToday: {},
  /** Turns to the day before, or after. */
  Turned: { days: Schema.Literals([-1, 1]) },
  PressedAdd: {},
  OpenedMeal: { id: Schema.String },
  OpenedReading: { mealId: Schema.String },
  Pulled: {},
  Refreshed: {},
  PressedRetry: {},
});
type Message = typeof Message.Type;

/** Noon on that day in UTC, which any clock names the same with `timeZone`. */
const noon = (date: string) => atWallClock(date, 12 * 60, "UTC");

const titleOf = (
  date: string,
  { locale, today }: { readonly locale: string; readonly today: string }
) =>
  formatDate(noon(date), {
    day: "numeric",
    locale,
    month: "long",
    timeZone: "UTC",
    weekday: "long",
    // A date of another year says so.
    ...(Str.slice(0, 4)(date) === Str.slice(0, 4)(today)
      ? {}
      : { year: "numeric" }),
  });

/** Nothing of the day was ever read here: why, and a way to try again. */
const Failed = (h: Look<Message>, trouble: Trouble) => {
  const { language } = h.reads.app;

  return h.view
    .style({
      alignItems: "center",
      flex: 1,
      gap: 16,
      justifyContent: "center",
      padding: 30,
    })
    .children(
      Text(h, "bodyStrong", "inkSecondary")
        .prop("role", "alert")
        .style({ textAlign: "center" })
        .children(
          t(
            language,
            trouble === "network" ? "details.day.offline" : "details.day.failed"
          )
        ),
      Button(h, {
        id: "retry",
        label: t(language, "common.retry"),
        onPress: Message.PressedRetry(),
        variant: "secondary",
      })
    );
};

/** The shape of a day while it is read. */
const Skeleton = (h: Look<Message>) => {
  const { language, scheme } = h.reads.app;
  const { color, radius, space } = theme(scheme);
  const card = h.view.style({
    backgroundColor: color.card,
    borderRadius: radius.card,
  });
  const name = h.view.style({
    backgroundColor: color.track,
    borderRadius: 6,
    height: 12,
    marginHorizontal: space.screen,
    marginTop: 28,
    width: 90,
  });
  const row = card.style({ height: 64, marginTop: space.sm });

  return h.view
    .props({
      accessibilityLabel: t(language, "details.day.loading"),
      accessible: true,
    })
    .style({ paddingHorizontal: space.screen, paddingTop: space.md })
    .children(card.style({ height: 76 }), name, row, name, row);
};

/** The day on screen was saved earlier: why it may be out of date. */
const Stale = (h: Look<Message>, trouble: Trouble) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);

  return Text(h, "caption", "inkSecondary")
    .style({ marginTop: space.sm, paddingHorizontal: 2 * space.screen })
    .children(
      t(
        language,
        trouble === "network"
          ? "details.day.staleOffline"
          : "details.day.staleFailed"
      )
    );
};

/** The day by its moments, dinner on top, as the journal reads today. */
const Moments = (
  h: Look<Message>,
  {
    date,
    shown: { body, day, entries, summary },
    timeZone,
  }: {
    readonly date: string;
    readonly shown: ShownDay;
    readonly timeZone: string;
  }
) => {
  const waiting = waitingReadings(entries);
  const moments = pastMoments({
    readings: day.reading,
    skipped: body.profile?.skippedMoments ?? [],
    summary,
    timeZone,
  });

  return Arr.map(moments, (moment, index) => {
    const { absent, mealType } = moment;

    return DayGroup(h, {
      index,
      moment,
      rows: [
        ...(absent === null
          ? []
          : [
              {
                key: "absent",
                row: AbsentMoment(h, {
                  key: `${mealType}:${index}`,
                  props: {
                    date,
                    fasted: absent === "fasted",
                    moment: mealType,
                  },
                }),
              },
            ]),
        ...Arr.map(moment.readings, (reading) => ({
          key: `reading:${reading.id}`,
          row: ReadingRow(h, {
            isWaiting: waiting.has(reading.id),
            mealType,
            onOpen: Message.OpenedReading({ mealId: reading.mealId }),
            reading,
          }),
        })),
        ...Arr.map(moment.meals, (meal) => ({
          key: meal.id,
          row: MealCard(h, {
            meal: cardMeal(meal),
            moment: false,
            onOpen: Message.OpenedMeal({ id: meal.id }),
          }),
        })),
      ],
    }).key(`${mealType}:${index}`);
  });
};

/** The two ways out of a day: the one before, and the one after. */
const Turns = (h: Look<Message>, isYesterday: boolean) => {
  const { language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const arrow = {
    alignItems: "center",
    height: 44,
    justifyContent: "center",
    width: 40,
  } as const;

  return Glass(h, { fallback: color.surface, interactive: true })
    .style({
      alignItems: "center",
      borderRadius: 22,
      flexDirection: "row",
      height: 44,
      paddingHorizontal: space.xs,
    })
    .children(
      Tap(h, { id: "previous", onPress: Message.Turned({ days: -1 }) })
        .prop("accessibilityLabel", t(language, "details.day.previous"))
        .style(arrow)
        .children(
          Icon({ color: color.ink, name: "back", size: 17, weight: "bold" })
        ),
      isYesterday
        ? // Today is a tab, under this page and whatever led to it.
          Tap(h, { id: "today", onPress: Message.PressedToday() })
            .prop("accessibilityLabel", t(language, "details.day.goToToday"))
            .style({
              alignItems: "center",
              flexDirection: "row",
              gap: 2,
              minHeight: 44,
              paddingLeft: space.xs,
              paddingRight: space.sm,
            })
            .children(
              Text(h, "meta", "accentText").children(
                t(language, "details.day.today")
              ),
              Icon({
                color: color.accentText,
                name: "chevron",
                size: 13,
                weight: "bold",
              })
            )
        : Tap(h, { id: "next", onPress: Message.Turned({ days: 1 }) })
            .prop("accessibilityLabel", t(language, "details.day.next"))
            .style(arrow)
            .children(
              Icon({
                color: color.ink,
                name: "chevron",
                size: 17,
                weight: "bold",
              })
            )
    );
};

/** Floats over the day, where the thumb is: a bar would take a row from it. */
const Add = (h: Look<Message>, title: string) => {
  const { insets, language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return h.view
    .style({
      alignItems: "center",
      bottom: insets.bottom + space.lg,
      left: 0,
      pointerEvents: "box-none",
      position: "absolute",
      right: 0,
    })
    .children(
      Tap(h, { haptic: true, id: "add", onPress: Message.PressedAdd() })
        .prop(
          "accessibilityLabel",
          t(language, "details.day.addLabel", { day: title })
        )
        .children(
          Glass(h, { fallback: color.card, interactive: true })
            .style({
              alignItems: "center",
              borderRadius: 24,
              flexDirection: "row",
              gap: space.sm,
              minHeight: 48,
              paddingHorizontal: 20,
            })
            .children(
              Icon({
                color: color.accentText,
                name: "plus",
                size: 17,
                weight: "bold",
              }),
              Text(h, "button", "accentText")
                .prop("maxFontSizeMultiplier", 1.3)
                .children(t(language, "details.day.add"))
            )
        )
    );
};

const DayPageEvents = UiSchema.TaggedEnum({
  /** To the tab of today, from wherever this day was opened. */
  LeftForToday: {},
});

const DayPageNoDeps = Native.component({
  name: "DayPage",
  props: Schema.Struct(AppRoute.routes.Day.params),
  model: Schema.Struct({
    /** The day on screen: the arrows turn it, and the sheet stays. */
    date: Schema.String,
    refreshing: Schema.Boolean,
    time: Schema.NullOr(PhoneTime),
  }),
  message: Message,
  events: DayPageEvents,
  queries: {
    ...personal,
    day: {
      query: SavedDay,
      args: ({ model, reads }) =>
        sheetOf({ date: model.date, person: reads.person }),
      // Another day under this one's name would mislead.
      dropPrevious: true,
    },
  },
  reads: { app: Ambient, person: SignedIn },
}).make({
  init: ($) => ({ date: $.props.date, refreshing: false, time: null }),
  update: {
    OpenedMeal: ($, { id }) =>
      $.run(
        AppRoute.Meal.push({
          params: { id },
          search: { date: $.model.date },
        }).pipe(Command.asNoop)
      ),
    OpenedReading: ($, { mealId }) =>
      $.run(
        AppRoute.Log.push({
          search: { date: $.model.date, meal: mealId },
        }).pipe(Command.asNoop)
      ),
    PressedAdd: ($) =>
      $.run(
        AppRoute.Camera.push({ search: { date: $.model.date } }).pipe(
          Command.asNoop
        )
      ),
    PressedClose: ($) => $.run(Router.Back.make({}).pipe(Command.asNoop)),
    PressedRetry: ($) =>
      $.run(
        Refresh.make({ day: dayOf($.reads.person, $.model.date) }).pipe(
          Command.asNoop
        )
      ),
    PressedToday: ($) => $.emit(DayPageEvents.LeftForToday()),
    Pulled: ($) =>
      $.evolve({ refreshing: true }).run(
        Refresh.make({ day: dayOf($.reads.person, $.model.date) }).pipe(
          Command.map(() => Message.Refreshed())
        )
      ),
    Refreshed: ($) => $.evolve({ refreshing: false }),
    Ticked: ($, { time }) => {
      const next = $.evolve({ time: () => time });

      // Only a day already lived: today is the tab under this page, and what
      // comes after is no day yet.
      return $.model.date < time.date
        ? next
        : next.run(Router.Back.make({}).pipe(Command.asNoop));
    },
    Turned: ($, { days }) =>
      $.evolve({ date: (date) => addDays(date, days), refreshing: false }),
  },
  subscriptions: () => [ticking((time) => Message.Ticked({ time }))],
  view: (h, { date, refreshing, time }) => {
    const { app, person } = h.reads;
    const { language, locale, scheme } = app;
    const { color, space } = theme(scheme);

    if (time === null || date >= time.date) {
      return Sheet(h, {
        children: Skeleton(h),
        onClose: Message.PressedClose(),
      });
    }

    const { awaited, shown, trouble } = readDay({
      date,
      now: time.now,
      person,
      queries: h.queries,
    });
    const title = Str.capitalize(titleOf(date, { locale, today: time.date }));
    const daysAgo = daysBetween(date, time.date);

    const body = () => {
      if (shown === null) {
        if (trouble !== null) {
          return Failed(h, trouble);
        }

        return awaited === null
          ? Skeleton(h)
          : Late(h, {
              view: ({ late }) => (late ? Failed(h, awaited) : Skeleton(h)),
            });
      }

      return Scroll(h, { sheet: true })
        .key(date)
        .contentContainerStyle({
          // Clear of what floats over its end.
          paddingBottom: app.insets.bottom + 96,
          paddingHorizontal: 0,
          paddingTop: space.md,
        })
        .children(
          RefreshControl(h)
            .refreshing(refreshing)
            .style({ colors: [color.accent], tintColor: color.accent })
            .on("refresh", Message.Pulled()),
          DayTotals(h, shown.summary),
          trouble !== null && Stale(h, trouble),
          awaited !== null &&
            Late(h, {
              view: ({ late }) => h.view.children(late && Stale(h, awaited)),
            }),
          Moments(h, { date, shown, timeZone: time.zone })
        );
    };

    return Sheet(h, {
      children: [
        h.view
          .style({
            paddingHorizontal: space.screen,
            paddingTop: space.sm,
          })
          .children(
            Text(h, "meta", "inkSecondary").children(
              daysAgo === 1
                ? t(language, "details.day.yesterday")
                : t(language, "details.day.daysAgo", { days: daysAgo })
            ),
            Heading(h, "title")
              .props({
                adjustsFontSizeToFit: true,
                minimumFontScale: 0.6,
                numberOfLines: 1,
              })
              .children(Str.capitalize(title))
          ),
        body(),
        Add(h, title),
      ],
      onClose: Message.PressedClose(),
      right: Turns(h, daysAgo === 1),
    });
  },
});

/** Any day before today, read as the journal reads today. */
export const DayPage = DayPageNoDeps.pipe(Component.provide(dayCommands));
