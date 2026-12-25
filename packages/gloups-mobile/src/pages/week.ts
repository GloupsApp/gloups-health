import { Switch } from "@effect/ui-native/kit/Switch";
import * as Native from "@effect/ui-native/Native";
import {
  SavedBody,
  SavedCooking,
  SavedDay,
  SavedMe,
  SavedShopping,
  stateOf,
} from "@gloups/client/saved";
import { Waiting } from "@gloups/client/waiting";
import { dayOf } from "@gloups/domain/Day/Day.id";
import type { CookingState } from "@gloups/domain/Kitchen/Cooking.state";
import { Slot } from "@gloups/domain/Kitchen/CookingSession";
import { KitchenRunId } from "@gloups/domain/Kitchen/KitchenRun.id";
import {
  type RunState,
  unasked,
} from "@gloups/domain/Kitchen/KitchenRun.state";
import { DEFAULT_KITCHEN } from "@gloups/domain/rules/kitchen";
import type { PlannedMeal } from "@gloups/domain/rules/planned";
import { mealTypeAt } from "@gloups/domain/rules/slot";
import * as Arr from "effect/Array";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { isTagged } from "effect/Predicate";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { dayName } from "#cards/planned";
import { CookingLoader } from "#drawings/Cooking";
import { formatCalories, formatKcal, formatMealType } from "#format/format";
import { dateFormat } from "#i18n/format";
import { t } from "#i18n/index";
import { BottomBar } from "#kit/BottomBar";
import { Button } from "#kit/Button";
import { DishArt } from "#kit/DishArt";
import { Group } from "#kit/Group";
import { Icon, type IconName } from "#kit/Icon";
import { arrive } from "#kit/motion";
import { Scroll } from "#kit/Scroll";
import { Sheet } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Eyebrow, Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import * as Kitchen from "#plans/commands";
import {
  cookingLines,
  CookingPlace,
  Footnote,
  Hairline,
  Notice,
  Tick,
} from "#plans/components/parts";
import * as Kept from "#plans/kept";
import {
  AskedInTurn,
  AskFailure,
  AskInTurn,
  breakdownOf,
  KitchenRuns,
  KitchenWish,
  NamedQuestion,
} from "#plans/runs";
import { accountOf, daysOf, shoppingOf, toBuy } from "#plans/sheets";
import {
  type Asked,
  BoxedMoment,
  boxedMoments,
  type Cell,
  cellIn,
  Choices,
  DAY_MOMENTS,
  dayLabel,
  isBlocked,
  Mode,
  slotKey,
  slotsFrom,
  sundayFrom,
  usualChoices,
  weekFrom,
} from "#plans/week";
import { askLabel, kitchenLine } from "#plans/words";
import { SignedIn } from "#session/components/SignedIn";
import { PhoneTime, ticking } from "#sync/clock";

import { AppRoute } from "../routes.ts";

/** About how long one meal of the week takes to write, for the bar to keep pace. */
const MEAL_MS = 8000;

/** Why the last week asked for came back empty. */
const TROUBLES = {
  error: "planning.week.error",
  full: "planning.week.full",
  quota: "planning.quotaWeek",
  usedUp: "common.usedUp",
} as const;

/** Their words are under `planning.week.modes`. */
const MODES: Readonly<Record<Mode, IconName>> = {
  batch: "box",
  daily: "forkKnife",
  mixed: "split",
};

const Message = UiSchema.TaggedEnum({
  ToldNow: { now: PhoneTime },
  ReadChoices: { choices: Choices },
  PressedMode: { mode: Mode },
  PressedBoxed: { moment: BoxedMoment },
  ToggledInBox: { inBox: Schema.Boolean },
  PressedCookDate: { date: Schema.String },
  PressedCell: { slot: Slot, on: Schema.Boolean },
  PressedKitchen: {},
  PressedAsk: { wishes: Schema.NonEmptyArray(KitchenWish) },
  Asked: AskedInTurn.fields,
  /** The sessions as the server has them. */
  SawSessions: { runs: Schema.Array(Schema.String) },
  PressedList: {},
  PressedClose: {},
});
type Message = typeof Message.Type;

const back = Router.Back.make({}).pipe(Command.asNoop);
const toBatch = AppRoute.Batch.replace().pipe(Command.asNoop);

const runsIn = (cooking: Option.Option<CookingState>): readonly string[] =>
  Option.match(cooking, { onNone: () => [], onSome: ({ runs }) => runs });

/** A week asked for, and the moments it fills. */
const WeekAsked = Schema.Struct({
  run: KitchenRunId,
  slots: Schema.Array(Slot),
});
type WeekAsked = typeof WeekAsked.Type;

/** One row of a grouped choice: its symbol, its words, the tick when it is chosen. */
const ChoiceRow = (
  h: Look<Message>,
  {
    detail,
    icon,
    id,
    index,
    label,
    on,
    onPress,
  }: {
    readonly id: string;
    readonly index: number;
    readonly label: string;
    readonly detail?: string;
    readonly icon?: IconName;
    readonly on: boolean;
    readonly onPress: Message;
  }
) => {
  const { hairline, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return Tap(h, { id, onPress, state: { checked: on, selected: on } })
    .key(id)
    .props({
      accessibilityLabel: detail === undefined ? label : `${label}, ${detail}`,
      // With a symbol it is one among several, without one of many ticks.
      role: icon === undefined ? "checkbox" : "radio",
    })
    .style({
      alignItems: "center",
      flexDirection: "row",
      gap: space.md,
      paddingLeft: space.lg,
    })
    .children(
      icon !== undefined &&
        h.view
          .style({
            alignItems: "center",
            backgroundColor: color.surface,
            borderRadius: 8,
            height: 32,
            justifyContent: "center",
            width: 32,
          })
          .children(Icon({ color: color.accentText, name: icon, size: 17 })),
      h.view
        .style({
          alignItems: "center",
          borderTopColor: color.line,
          borderTopWidth: index === 0 ? 0 : hairline,
          flex: 1,
          flexDirection: "row",
          gap: space.md,
          minHeight: detail === undefined ? 44 : 60,
          paddingRight: space.lg,
          paddingVertical: space.sm,
        })
        .children(
          h.view
            .style({ flex: 1 })
            .children(
              Text(h, "body").children(label),
              detail !== undefined &&
                Text(h, "caption", "inkSecondary").children(detail)
            ),
          on &&
            Icon({
              color: color.accentText,
              name: "check",
              size: 17,
              weight: "bold",
            })
        )
    );
};

/** A group under its small title. */
const Section = <
  const C extends readonly Native.NoTextInput<Message, unknown>[],
>(
  h: Look<Message>,
  { children, title }: { readonly title: string; readonly children: C }
) =>
  h.view.style({ gap: 6 }).children(
    Eyebrow(h)
      .style({ paddingHorizontal: theme(h.reads.app.scheme).space.lg })
      .children(title),
    ...children
  );

const Modes = (h: Look<Message>, chosen: Mode) => {
  const { language } = h.reads.app;

  return Group(h)
    .prop("role", "radiogroup")
    .children(
      Arr.map(["daily", "batch", "mixed"] as const, (mode, index) =>
        ChoiceRow(h, {
          detail: t(language, `planning.week.modes.${mode}.detail`),
          icon: MODES[mode],
          id: mode,
          index,
          label: t(language, `planning.week.modes.${mode}.label`),
          on: mode === chosen,
          onPress: Message.PressedMode({ mode }),
        })
      )
    );
};

/** The day the session is cooked, and whether the boxes cook by themselves. */
const CookingDay = (
  h: Look<Message>,
  {
    cookDate,
    inBox,
    today,
  }: {
    readonly cookDate: string;
    readonly inBox: boolean;
    readonly today: string;
  }
) => {
  const { app } = h.reads;
  const { language, locale, scheme } = app;
  const { color, space } = theme(scheme);
  const initial = dateFormat({ timeZone: "UTC", weekday: "narrow" }, locale);
  const inBoxLabel = t(language, "planning.week.inBox");

  const days = Group(h)
    .prop("role", "radiogroup")
    .style({
      flexDirection: "row",
      paddingHorizontal: space.sm,
      paddingVertical: space.xs,
    })
    .children(
      Arr.map(weekFrom(today), (date) => {
        const on = date === cookDate;

        return Tap(h, {
          id: `cook ${date}`,
          onPress: Message.PressedCookDate({ date }),
          state: { checked: on, selected: on },
        })
          .key(date)
          .props({
            accessibilityLabel: dayLabel(date, { ...app, today }),
            role: "radio",
          })
          .style({
            alignItems: "center",
            flex: 1,
            height: 48,
            justifyContent: "center",
          })
          .children(
            h.view
              .style({
                alignItems: "center",
                backgroundColor: on ? color.primaryFill : color.surface,
                borderRadius: 18,
                height: 36,
                justifyContent: "center",
                width: 36,
              })
              .children(
                Text(h, "meta", on ? "onPrimary" : "ink")
                  .prop("maxFontSizeMultiplier", 1.2)
                  .children(Str.toUpperCase(initial.format(Date.parse(date))))
              )
          );
      })
    );

  return Section(h, {
    children: [
      days,
      Group(h)
        .style({
          alignItems: "center",
          flexDirection: "row",
          gap: space.md,
          marginTop: space.sm,
          minHeight: 50,
          paddingHorizontal: space.lg,
        })
        .children(
          Text(h, "body").style({ flex: 1 }).children(inBoxLabel),
          Switch(h, {
            onToggle: ({ checked }) => Message.ToggledInBox({ inBox: checked }),
            props: { checked: inBox, trackColor: { true: color.primaryFill } },
          })
            .prop("accessibilityLabel", inBoxLabel)
            // The kit puts it at the top of its row.
            .style({ alignSelf: "center" })
        ),
      Footnote(h).children(t(language, "planning.week.inBoxNote")),
    ],
    title: t(language, "planning.week.cookOn"),
  });
};

/** One moment of the table. */
const CellTap = (
  h: Look<Message>,
  {
    boxed,
    cell,
    slot,
    today,
  }: {
    readonly slot: Slot;
    readonly cell: Cell;
    /** Filled by the session rather than cooked on the day. */
    readonly boxed: boolean;
    readonly today: string;
  }
) => {
  const { app } = h.reads;
  const { language, scheme } = app;
  const { color, radius } = theme(scheme);
  const on = cell === "on";

  return Tap(h, {
    // A planned meal shows its word at full strength; a closed one has a fade of its own.
    dim: false,
    disabled: cell === "planned" || cell === "closed",
    id: slotKey(slot),
    onPress: Message.PressedCell({ on: !on, slot }),
    state: { checked: on },
  })
    .key(slotKey(slot))
    .props({
      accessibilityLabel: `${formatMealType(slot.mealType, language)}, ${dayLabel(slot.date, { ...app, today })}`,
      role: "checkbox",
    })
    .style({
      alignItems: "center",
      flex: 1,
      height: 44,
      justifyContent: "center",
      opacity: cell === "closed" ? 0.3 : 1,
    })
    .children(
      cell === "planned"
        ? h.view
            .style({
              backgroundColor: color.surface,
              borderRadius: radius.pill,
              paddingHorizontal: 7,
              paddingVertical: 1,
            })
            .children(
              Text(h, "caption", "inkSecondary")
                .prop("maxFontSizeMultiplier", 1.2)
                .style({ fontSize: 12, lineHeight: 16 })
                .children(t(language, "planning.week.planned"))
            )
        : Tick(h, { icon: boxed ? "box" : "check", on })
    );
};

/** The seven days by the four moments, each one to tick. */
const Table = (
  h: Look<Message>,
  {
    boxed,
    cell,
    today,
  }: {
    readonly boxed: readonly BoxedMoment[];
    readonly cell: (slot: Slot) => Cell;
    readonly today: string;
  }
) => {
  const { app } = h.reads;
  const { language, scheme } = app;
  const { space } = theme(scheme);
  const days = weekFrom(today);
  const isBoxed = Schema.is(Schema.Literals(boxed));

  return Group(h)
    .style({
      flexDirection: "row",
      gap: space.xs,
      paddingHorizontal: space.lg,
      paddingVertical: space.sm,
    })
    .children(
      // The day names make a column as wide as the longest of them, so none is cut.
      h.view.style({ minWidth: 64 }).children(
        h.view.style({ height: 22 }),
        Arr.map(days, (date) =>
          h.view
            .key(date)
            .style({ height: 44, justifyContent: "center" })
            .children(
              Text(h, "meta")
                .prop("maxFontSizeMultiplier", 1.3)
                .children(dayName(date, { ...app, weekday: "short" }))
            )
        )
      ),
      h.view.style({ flex: 1 }).children(
        h.view
          .style({ alignItems: "center", flexDirection: "row", height: 22 })
          .children(
            Arr.map(DAY_MOMENTS, (moment) =>
              Text(h, "caption", "inkSecondary")
                .key(moment)
                .prop("maxFontSizeMultiplier", 1.2)
                .style({ flex: 1, fontSize: 12, textAlign: "center" })
                .children(t(language, `planning.week.column.${moment}`))
            )
          ),
        Arr.map(days, (date) =>
          h.view
            .key(date)
            .style({ flexDirection: "row" })
            .children(
              Arr.map(DAY_MOMENTS, (mealType) => {
                const slot = { date, mealType };

                return CellTap(h, {
                  boxed: isBoxed(mealType),
                  cell: cell(slot),
                  slot,
                  today,
                });
              })
            )
        )
      )
    );
};

/** The week is planned: how many meals, and what is left to buy. */
const Done = (
  h: Look<Message>,
  { count, items }: { readonly count: number; readonly items: number }
) => {
  const { language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const left = t(
    language,
    items === 1 ? "planning.week.itemOne" : "planning.week.itemOther",
    { items }
  );

  return Group(h)
    .style({
      alignItems: "center",
      flexDirection: "row",
      gap: space.md,
      paddingLeft: space.lg,
      paddingVertical: space.md,
    })
    .children(
      h.view
        .style({
          alignItems: "center",
          backgroundColor: color.positive,
          borderRadius: 16,
          height: 32,
          justifyContent: "center",
          width: 32,
        })
        .children(
          Icon({
            color: color.onPrimary,
            name: "check",
            size: 16,
            weight: "bold",
          })
        ),
      h.view
        .style({ flex: 1 })
        .children(
          Text(h, "label").children(t(language, "planning.week.doneTitle")),
          Text(h, "caption", "inkSecondary").children(
            `${t(language, "planning.week.mealsPlanned", { count })} · ${left}`
          )
        ),
      Tap(h, { id: "list", onPress: Message.PressedList() })
        .prop("accessibilityLabel", t(language, "planning.week.seeListA11y"))
        .style({
          justifyContent: "center",
          minHeight: 44,
          paddingHorizontal: space.lg,
        })
        .children(
          Text(h, "body", "accentText").children(
            t(language, "planning.week.see")
          )
        )
    );
};

/** A meal of the week, once written. */
const Meal = (h: Look<Message>, meal: PlannedMeal) => {
  const { app } = h.reads;
  const { language, scheme } = app;
  const { space } = theme(scheme);
  const { description, mealType, title, totalKcal } = meal;
  const moment = formatMealType(mealType, language);

  return h.view
    .props({
      accessibilityLabel: `${moment}, ${title}, ${formatKcal(totalKcal, language)} calories`,
      accessible: true,
    })
    .style({
      alignItems: "center",
      flexDirection: "row",
      gap: space.md,
      paddingHorizontal: space.lg,
      paddingVertical: 10,
    })
    .pipe(arrive(app))
    .children(
      DishArt(h, { mealType, radius: 10, size: 44, title }),
      h.view.style({ flex: 1 }).children(
        Text(h, "label").children(title),
        Text(h, "caption", "inkSecondary")
          .prop("numberOfLines", 1)
          .children(
            Arr.join(
              [
                moment,
                formatCalories(totalKcal, language),
                ...(description === null ? [] : [description]),
              ],
              " · "
            )
          )
      )
    );
};

/** What came of a week asked for: every moment, its meal once written. */
const weekOf = (slots: readonly Slot[], run: RunState) => {
  const { parts, status } = run;
  const meals = Arr.flatMap(parts, (part) =>
    isTagged(part, "Meal") ? [{ date: part.date, meal: part.plan }] : []
  );
  const writing = status === "unasked" || status === "writing";
  const places = Arr.flatMap(slots, (slot) => {
    const meal = Arr.findFirst(
      meals,
      (one) => one.date === slot.date && one.meal.mealType === slot.mealType
    ).pipe(
      Option.map((one) => one.meal),
      Option.getOrNull
    );

    return meal === null && !writing ? [] : [{ ...slot, meal }];
  });

  return {
    count: meals.length,
    /** The moments that got no meal. */
    missing: Arr.filter(
      slots,
      (slot) => !Arr.some(places, (place) => slotKey(place) === slotKey(slot))
    ),
    places,
    /** Why nothing came of it, or only some of its meals, once it ended. */
    trouble:
      status === "failed" || (meals.length === 0 && !writing)
        ? status === "full"
          ? ("full" as const)
          : breakdownOf(run)
        : null,
    writing,
  };
};

const Written = (
  h: Look<Message>,
  {
    asked,
    today,
    week,
  }: {
    readonly week: ReturnType<typeof weekOf>;
    readonly asked: number;
    readonly today: string;
  }
) => {
  const { app } = h.reads;
  const { language } = app;
  const dates = Arr.dedupe(Arr.map(week.places, ({ date }) => date));

  return [
    week.writing &&
      CookingLoader(h, {
        props: {
          caption: t(language, "planning.week.progress", {
            done: week.count,
            total: asked,
          }),
          done: week.count,
          lines: cookingLines(language),
          stepMs: MEAL_MS,
          total: asked,
        },
      }),
    ...Arr.map(dates, (date) =>
      Section(h, {
        children: [
          Group(h).children(
            Arr.map(
              Arr.filter(week.places, (place) => place.date === date),
              ({ meal, mealType }, index) =>
                h.view.key(mealType).children(
                  index > 0 && Hairline(h, 72),
                  meal === null
                    ? CookingPlace(h, {
                        id: slotKey({ date, mealType }),
                        index,
                        label: t(language, `planning.week.column.${mealType}`),
                        size: 44,
                      })
                    : Meal(h, meal)
                )
            )
          ),
        ],
        title: dayLabel(date, { ...app, today }),
      }).key(date)
    ),
  ];
};

/**
 * The week in one question: tick the meals to plan, then cook them day by day
 * or in one batch session. Either way each meal or box is sized for its part of
 * its day. Day by day, the meals are planned as they are written; a session is
 * read over first, on the batch page.
 */
const WeekPageNoDeps = Native.component({
  name: "WeekPage",
  model: Schema.Struct({
    /** Null until the clock is read. */
    now: Schema.NullOr(PhoneTime),
    choices: Choices,
    /** The cooking day chosen, instead of Sunday. */
    cookDate: Schema.NullOr(Schema.String),
    ticked: Schema.Record(Schema.String, Schema.Boolean),
    /** Whether the questions are on their way. */
    asking: Schema.Boolean,
    /** The week being written. */
    week: Schema.NullOr(WeekAsked),
    /** The session asked for, until the batch page can show it. */
    session: Schema.NullOr(KitchenRunId),
    failure: Schema.NullOr(AskFailure),
    /** A question whose answer was lost: asked again, it is the same one. */
    lost: Schema.NullOr(NamedQuestion),
  }),
  message: Message,
  reads: { app: Ambient, person: SignedIn },
  queries: {
    answer: {
      query: KitchenRuns,
      args: ({ model }) =>
        model.week === null ? undefined : { run: model.week.run },
      dropPrevious: true,
    },
    body: { query: SavedBody, args: ({ reads }) => ({ person: reads.person }) },
    cooking: {
      query: SavedCooking,
      args: ({ reads }) => ({ person: reads.person }),
      onChange: (cooking) =>
        Message.SawSessions({ runs: cooking.pipe(stateOf, runsIn) }),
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
    me: { query: SavedMe, args: ({ reads }) => ({ person: reads.person }) },
    outbox: { query: Waiting, args: () => ({}) },
    shopping: {
      query: SavedShopping,
      args: ({ reads }) => ({ person: reads.person }),
    },
  },
}).make({
  init: ($) =>
    $.set({
      asking: false,
      choices: usualChoices,
      cookDate: null,
      failure: null,
      lost: null,
      now: null,
      session: null,
      ticked: {},
      week: null,
    }).run(
      Kept.ReadChoices.make({}).pipe(
        Command.map((choices) => Message.ReadChoices({ choices }))
      )
    ),
  subscriptions: () => [ticking((now) => Message.ToldNow({ now }))],
  update: {
    Asked: ($, { began, refused }) => {
      const week = Arr.findFirst(
        began,
        ({ run, wish }): Option.Option<WeekAsked> =>
          isTagged(wish, "Week")
            ? Option.some({ run, slots: wish.slots })
            : Option.none()
      );
      const session = Arr.findFirst(began, ({ wish }) =>
        isTagged(wish, "Batch")
      );
      const next = $.evolve({
        asking: false,
        failure: () => refused?.reason ?? null,
        lost: () =>
          refused?.reason === "error"
            ? { run: refused.run, wish: refused.wish }
            : null,
        session: () =>
          session.pipe(
            Option.map(({ run }) => run),
            Option.getOrNull
          ),
        week: () => Option.getOrNull(week),
      });
      const known = stateOf($.queries.cooking).pipe(runsIn);

      return Option.exists(session, ({ run }) => Arr.contains(known, run))
        ? next.run(toBatch)
        : next;
    },
    PressedAsk: ($, { wishes }) =>
      $.model.asking
        ? $.model
        : $.evolve({
            asking: true,
            failure: () => null,
            week: () => null,
          }).run(
            AskInTurn.make({
              language: $.reads.app.language,
              lost: $.model.lost,
              person: $.reads.person,
              wishes,
            }).pipe(Command.map(Message.Asked))
          ),
    PressedBoxed: ($, { moment }) => {
      const { choices } = $.model;
      const mixed = Arr.contains(choices.mixed, moment)
        ? Arr.filter(choices.mixed, (one) => one !== moment)
        : Arr.append(choices.mixed, moment);
      const next = { ...choices, mixed };

      return $.evolve({ choices: () => next }).run(
        Kept.KeepChoices.make({ choices: next })
      );
    },
    PressedCell: ($, { on, slot }) =>
      $.evolve({ ticked: (ticked) => ({ ...ticked, [slotKey(slot)]: on }) }),
    PressedClose: ($) => $.run(back),
    PressedCookDate: ($, { date }) => $.evolve({ cookDate: () => date }),
    PressedKitchen: ($) => $.run(AppRoute.Kitchen.push().pipe(Command.asNoop)),
    PressedList: ($) => $.run(AppRoute.Courses.push().pipe(Command.asNoop)),
    PressedMode: ($, { mode }) => {
      const next = { ...$.model.choices, mode };

      return $.evolve({ choices: () => next }).run(
        Kept.KeepChoices.make({ choices: next })
      );
    },
    ReadChoices: ($, { choices }) => $.evolve({ choices: () => choices }),
    SawSessions: ($, { runs }) => {
      const { session } = $.model;

      return session !== null && Arr.contains(runs, session)
        ? $.run(toBatch)
        : $.model;
    },
    ToggledInBox: ($, { inBox }) => {
      const next = { ...$.model.choices, inBox };

      return $.evolve({ choices: () => next }).run(
        Kept.KeepChoices.make({ choices: next })
      );
    },
    ToldNow: ($, { now }) => $.evolve({ now: () => now }),
  },
  view: (h, model) => {
    const { app, person } = h.reads;
    const { language, scheme } = app;
    const { space } = theme(scheme);
    const { asking, choices, failure, now, session, ticked } = model;
    const { answer, body, days, me, outbox, shopping } = h.queries;
    const onClose = Message.PressedClose();
    const page = Scroll(h, { sheet: true }).contentContainerStyle({
      gap: space.xl,
      paddingBottom: 24,
      paddingTop: space.xs,
    });

    if (now === null) {
      return Sheet(h, { children: page, onClose });
    }

    const today = now.date;
    const week =
      model.week === null
        ? null
        : weekOf(
            model.week.slots,
            answer.pipe(
              AsyncResult.value,
              Option.getOrElse(() => unasked)
            )
          );
    const isBusy = asking || session !== null;
    const isWritten =
      week !== null && (week.trouble === null || week.count > 0) && !isBusy;
    const trouble = failure ?? week?.trouble ?? null;
    const notice =
      trouble !== null &&
      !isBusy &&
      Notice(h).children(
        isWritten && trouble === "error"
          ? // Its boxes were not asked for, or its meals stopped coming.
            t(
              language,
              failure === null ? "planning.week.cut" : "planning.batch.error"
            )
          : t(language, TROUBLES[trouble])
      );

    if (isWritten) {
      const asksAgain =
        failure === null &&
        (trouble === "error" || trouble === "usedUp") &&
        week.missing.length > 0;

      return Sheet(h, {
        children: [
          page.children(
            Heading(h, "title").children(
              t(language, "planning.week.title.done")
            ),
            notice,
            !week.writing &&
              h.view.style({ gap: 6 }).children(
                Done(h, {
                  count: week.count,
                  items: toBuy(shoppingOf({ outbox, person, shopping })),
                }),
                Footnote(h).children(t(language, "planning.week.changeTip"))
              ),
            Written(h, {
              asked: model.week?.slots.length ?? 1,
              today,
              week,
            })
          ),
          !week.writing &&
            BottomBar(h).children(
              asksAgain &&
                Button(h, {
                  id: "missing",
                  label: t(language, "planning.week.askMissing"),
                  onPress: Message.PressedAsk({
                    wishes: [{ _tag: "Week", slots: week.missing }],
                  }),
                }),
              Button(h, {
                id: "seeWeek",
                label: t(language, "planning.week.seeWeek"),
                onPress: onClose,
                variant: asksAgain ? "secondary" : "primary",
              })
            ),
        ],
        onClose,
      });
    }

    const { inBox, mixed, mode } = choices;
    const kitchen = accountOf(me).pipe(
      Option.match({
        onNone: () => DEFAULT_KITCHEN,
        onSome: (account) => account.kitchen,
      })
    );
    const cookDate = model.cookDate ?? sundayFrom(today);
    const cell = cellIn({
      cookDate,
      mixed,
      mode,
      moment: mealTypeAt(now.now, now.zone),
      planned: Arr.flatMap(daysOf({ days, outbox }), ({ date, day }) =>
        Arr.map(day.plans, ({ mealType }) => ({ date, mealType }))
      ),
      skipped: stateOf(body).pipe(
        Option.match({
          onNone: () => [],
          onSome: ({ profile }) => profile?.skippedMoments ?? [],
        })
      ),
      ticked,
      today,
    });

    const boxed = boxedMoments({ mixed, mode });
    const isBoxed = Schema.is(Schema.Literals(boxed));
    const slots = Arr.filter(slotsFrom(today), (slot) => cell(slot) === "on");
    const fresh = Arr.filter(slots, ({ mealType }) => !isBoxed(mealType));
    const boxes = Arr.flatMap(slots, ({ date, mealType }) =>
      isBoxed(mealType) ? [{ date, mealType }] : []
    );
    const asked: Asked = { boxes: boxes.length, meals: fresh.length, mode };
    const wishes: readonly KitchenWish[] = [
      ...(fresh.length > 0 ? [{ _tag: "Week" as const, slots: fresh }] : []),
      ...(mode === "daily"
        ? []
        : [
            {
              _tag: "Batch" as const,
              cookDate,
              inBox,
              people: kitchen.household,
              slots: boxes,
            },
          ]),
    ];
    const canAsk =
      Arr.isReadonlyArrayNonEmpty(wishes) &&
      !isBlocked({ ...asked, hasKitchen: kitchen.equipment.length > 0 });

    const setup = page.children(
      h.view
        .style({ gap: space.xxs })
        .children(
          Heading(h, "title").children(
            t(language, "planning.week.title.setup")
          ),
          Text(h, "body", "inkSecondary").children(
            t(language, "planning.week.intro")
          )
        ),
      notice,
      Modes(h, mode),
      mode !== "daily" && CookingDay(h, { cookDate, inBox, today }),
      mode === "mixed" &&
        Section(h, {
          children: [
            Group(h).children(
              Arr.map(BoxedMoment.literals, (moment, index) =>
                ChoiceRow(h, {
                  id: `box ${moment}`,
                  index,
                  label: t(language, `planning.week.column.${moment}`),
                  on: Arr.contains(mixed, moment),
                  onPress: Message.PressedBoxed({ moment }),
                })
              )
            ),
            Footnote(h).children(t(language, "planning.week.restDaily")),
          ],
          title: t(language, "planning.week.boxed"),
        }),
      Section(h, {
        children: [Table(h, { boxed, cell, today })],
        title: t(language, "planning.week.toPlan"),
      }),
      Tap(h, { id: "kitchen", onPress: Message.PressedKitchen() })
        .prop("accessibilityLabel", t(language, "planning.week.kitchen.a11y"))
        .children(
          Group(h)
            .style({
              alignItems: "center",
              flexDirection: "row",
              gap: space.md,
              minHeight: 58,
              paddingHorizontal: space.lg,
              paddingVertical: 10,
            })
            .children(
              h.view
                .style({ flex: 1 })
                .children(
                  Text(h, "body").children(
                    t(language, "planning.week.kitchen.title")
                  ),
                  Text(h, "caption", "inkSecondary")
                    .prop("numberOfLines", 1)
                    .children(kitchenLine(kitchen, language))
                ),
              Text(h, "body", "accentText").children(t(language, "common.edit"))
            )
        )
    );

    return Sheet(h, {
      children: [
        setup,
        BottomBar(h).children(
          Button(h, {
            disabled: !canAsk,
            id: "ask",
            label: askLabel({
              ...asked,
              household: kitchen.household,
              language,
            }),
            loading: isBusy,
            onPress: () =>
              Arr.isReadonlyArrayNonEmpty(wishes)
                ? Message.PressedAsk({ wishes })
                : undefined,
          }),
          mode === "mixed" &&
            Text(h, "caption", "inkSecondary")
              .style({ paddingBottom: space.xxs, textAlign: "center" })
              .children(t(language, "planning.week.twoRequests"))
        ),
      ],
      onClose,
    });
  },
});

export const WeekPage = WeekPageNoDeps.pipe(
  Component.provide(Layer.merge(Kitchen.layer, Kept.layer))
);
