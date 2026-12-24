import * as Native from "@effect/ui-native/Native";
import { SavedCooking, SavedShopping, stateOf } from "@gloups/client/saved";
import { Keep, Waiting } from "@gloups/client/waiting";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { CallOffBatch } from "@gloups/domain/Kitchen/CallOffBatch.command";
import { CheckShoppingItem } from "@gloups/domain/Kitchen/CheckShoppingItem.command";
import {
  currentAt,
  nothingCooking,
} from "@gloups/domain/Kitchen/Cooking.state";
import {
  type CookingSession,
  datesOf,
} from "@gloups/domain/Kitchen/CookingSession";
import type { ShoppingItem } from "@gloups/domain/Kitchen/ShoppingItem";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Router from "effect/ui/Router";
import * as Subscription from "effect/ui/Subscription";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { dayName } from "#cards/planned";
import { SourcesLink } from "#cards/SourcesLink";
import { formatMealType } from "#format/format";
import { applianceLabel } from "#format/kitchen";
import { t } from "#i18n/index";
import { BottomBar } from "#kit/BottomBar";
import { Button } from "#kit/Button";
import { Group } from "#kit/Group";
import { Icon } from "#kit/Icon";
import { Scroll } from "#kit/Scroll";
import { Tap } from "#kit/Tap";
import { Eyebrow, Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { LARGEST_IN_BAR } from "#kit/typography";
import { UnderClock } from "#kit/UnderClock";
import { KeepAwake } from "#native/services/KeepAwake";
import { boxCount, duration, timelineOf } from "#plans/batch";
import * as Kitchen from "#plans/commands";
import {
  confirm,
  Footnote,
  Line,
  sayTrouble,
  Tick,
  Ticked,
  Unreached,
} from "#plans/components/parts";
import {
  AskToRing,
  AskToRingLive,
  AskToRingOnTime,
  AskToRingOnTimeLive,
  TimerAlerts,
} from "#plans/components/TimerAlerts";
import { TimerCapsule } from "#plans/components/TimerCapsule";
import * as Kept from "#plans/kept";
import { isUnreached, shoppingOf } from "#plans/sheets";
import { alertsOf, timersOf } from "#plans/timer-alerts";
import { SignedIn } from "#session/components/SignedIn";
import { aboutLine, nameAndQuantity, openFirst, usesOf } from "#shopping/lines";
import { PhoneTime, ticking } from "#sync/clock";

import { AppRoute } from "../../routes.ts";

const Message = UiSchema.TaggedEnum({
  ToldNow: { now: PhoneTime },
  ReadProgress: { progress: Schema.NullOr(Kept.Progress) },
  PressedStep: { batchId: Schema.String, step: Schema.Int },
  PressedTimer: {
    batchId: Schema.String,
    step: Schema.Int,
    minutes: Schema.Int,
  },
  StartedTimer: {
    batchId: Schema.String,
    step: Schema.Int,
    endsAt: Schema.Int,
  },
  AnsweredRing: { asked: Schema.Boolean },
  AnsweredOnTime: { allowed: Schema.Boolean },
  PressedShopped: { batchId: Schema.String, shopped: Schema.Boolean },
  PressedItem: { itemId: Schema.String, checked: Schema.Boolean },
  PressedCallOff: { batchId: Schema.String },
  AnsweredCallOff: { batchId: Schema.String, sure: Schema.Boolean },
  CalledOff: {},
  Failed: { trouble: Schema.Literals(["server", "unknown"]) },
  Kept: {},
  PressedRetry: {},
  PressedBack: {},
});
type Message = typeof Message.Type;

const StartTimer = Command.make(
  "BatchSession.startTimer",
  {
    args: {
      batchId: Schema.String,
      minutes: Schema.Int,
      step: Schema.Int,
    },
  },
  ({ batchId, minutes, step }) =>
    Effect.map(Clock.currentTimeMillis, (now) =>
      Message.StartedTimer({ batchId, endsAt: now + minutes * 60_000, step })
    )
);

const Reload = Command.make("BatchSession.reload", {}, () =>
  Effect.all([SavedCooking.invalidate(), SavedShopping.invalidate()], {
    concurrency: "unbounded",
    discard: true,
  })
);

/** The screen stays lit while a session is open: the hands are rarely clean. */
const awake = Subscription.make(
  "awake",
  Stream.unwrap(KeepAwake.use(({ hold }) => Effect.as(hold, Stream.never)))
);

/** The page's scroll, whose first row stands a little below the clock. */
const Body = (h: Look<Message>) => {
  const { insets, os } = h.reads.app;

  return Scroll(h).contentContainerStyle({
    paddingTop: 6 + (os === "ios" ? 0 : insets.top),
  });
};

const Back = (h: Look<Message>) => {
  const { language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);

  return Tap(h, { id: "back", onPress: Message.PressedBack() })
    .prop("accessibilityLabel", t(language, "common.back"))
    .style({
      alignItems: "center",
      alignSelf: "flex-start",
      flexDirection: "row",
      gap: 2,
      marginLeft: -6,
      minHeight: 44,
      paddingRight: space.sm,
    })
    .children(
      Icon({
        color: color.accentText,
        name: "back",
        size: 20,
        weight: "bold",
      }),
      Text(h, "body", "accentText")
        .prop("maxFontSizeMultiplier", LARGEST_IN_BAR)
        .children(t(language, "common.back"))
    );
};

const CallOff = (
  h: Look<Message>,
  {
    batchId,
    disabled,
  }: { readonly batchId: string; readonly disabled: boolean }
) => {
  const label = t(h.reads.app.language, "planning.session.cancel");

  return Group(h).children(
    Tap(h, {
      disabled,
      id: "callOff",
      onPress: Message.PressedCallOff({ batchId }),
      state: { busy: disabled },
    })
      .prop("accessibilityLabel", label)
      .style({ alignItems: "center", justifyContent: "center", minHeight: 50 })
      .children(Text(h, "body", "danger").children(label))
  );
};

/** What this session needs from the shop. A line ticked here is ticked on the list too. */
const Shopping = (h: Look<Message>, items: readonly ShoppingItem[]) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);

  return Group(h).children(
    Arr.map(items, (item, index) => {
      const { alternative, checked, id, name } = item;
      const about = aboutLine({ alternative, language, usedFor: usesOf(item) });

      return Tap(h, {
        id: `item ${id}`,
        onPress: Message.PressedItem({ checked: !checked, itemId: id }),
        state: { checked },
      })
        .key(id)
        .props({ accessibilityLabel: name, role: "checkbox" })
        .style({
          alignItems: "center",
          flexDirection: "row",
          gap: space.md,
          paddingLeft: space.lg,
        })
        .children(
          Tick(h, { on: checked }),
          Line(h, index).children(
            h.view
              .style({ flex: 1 })
              .children(
                Ticked(h, { on: checked }).children(nameAndQuantity(item)),
                !checked &&
                  about !== "" &&
                  Text(h, "caption", "inkSecondary")
                    .prop("numberOfLines", 2)
                    .children(about)
              )
          )
        );
    })
  );
};

/** One step of the thread, and its timer when it goes on by itself. */
const Step = (
  h: Look<Message>,
  {
    index,
    isNext,
    place,
    progress,
    session,
  }: {
    readonly session: CookingSession;
    readonly progress: Kept.Progress;
    /** Its place in the session. */
    readonly place: number;
    /** Its place in its run. */
    readonly index: number;
    readonly isNext: boolean;
  }
) => {
  const { hairline, language, scheme } = h.reads.app;
  const { color, radius, space } = theme(scheme);
  const step = session.steps[place];

  if (step === undefined) {
    return null;
  }

  const { appliance, minutes, passive, recipe, text } = step;
  const { id: batchId } = session;
  const done = Arr.contains(progress.checked, place);
  const isRunning = Arr.some(progress.timers, (timer) => timer.step === place);
  const dish = recipe === null ? undefined : session.recipes[recipe]?.title;
  const length = `${minutes}\u00A0min`;

  const timer = isRunning
    ? Icon({ color: color.accentText, name: "timer", size: 18 })
    : Tap(h, {
        hitSlop: 8,
        id: `timer ${place}`,
        onPress: Message.PressedTimer({ batchId, minutes, step: place }),
      })
        .prop(
          "accessibilityLabel",
          t(language, "planning.session.timerA11y", { minutes })
        )
        .style({
          alignItems: "center",
          borderColor: color.line,
          borderRadius: radius.pill,
          borderWidth: hairline * 2,
          flexDirection: "row",
          gap: 5,
          minHeight: 30,
          paddingHorizontal: 10,
        })
        .children(
          Icon({ color: color.accentText, name: "timer", size: 14 }),
          Text(h, "meta", "accentText")
            .prop("maxFontSizeMultiplier", 1.3)
            .children(length)
        );

  return h.view
    .key(String(place))
    .style({
      alignItems: "flex-start",
      flexDirection: "row",
      gap: space.md,
      paddingLeft: space.lg,
    })
    .children(
      Tap(h, {
        hitSlop: 10,
        id: `step ${place}`,
        onPress: Message.PressedStep({ batchId, step: place }),
        state: { checked: done },
      })
        .props({ accessibilityLabel: text, role: "checkbox" })
        .style({ marginTop: 12 })
        .children(Tick(h, { on: done })),
      Line(h, index)
        .style({ gap: space.sm, minHeight: 0, paddingVertical: 10 })
        .children(
          h.view.style({ flex: 1 }).children(
            Ticked(h, {
              on: done,
              style: isNext ? "bodyStrong" : "body",
            }).children(text),
            Text(h, "caption", "inkSecondary").children(
              Arr.join(
                [
                  ...(dish === undefined ? [] : [dish]),
                  ...(appliance === null
                    ? []
                    : [applianceLabel(appliance, language)]),
                  length,
                ],
                " · "
              )
            )
          ),
          passive && !done && timer
        )
    );
};

/** The boxes to fill once all is cooked, and where each one waits. */
const Boxes = (h: Look<Message>, session: CookingSession) => {
  const { app } = h.reads;
  const { language, scheme } = app;
  const { color, space } = theme(scheme);
  const { boxes, recipes } = session;

  return [
    Eyebrow(h)
      .style({ paddingHorizontal: space.lg })
      .children(
        t(language, "planning.session.boxing", { boxes: boxCount(session) })
      ),
    Group(h).children(
      Arr.map(boxes, ({ date, mealType, recipe, storage }, index) => {
        const moment =
          mealType === "snack"
            ? t(language, "planning.session.dessert")
            : Str.toLowerCase(formatMealType(mealType, language));

        return h.view
          .key(`${date} ${mealType}`)
          .style({
            alignItems: "center",
            flexDirection: "row",
            gap: space.md,
            paddingLeft: space.lg,
          })
          .children(
            Icon({
              color: color.inkSecondary,
              name: storage === "freezer" ? "snowflake" : "fridge",
              size: 17,
            }),
            Line(h, index).children(
              h.view.style({ flex: 1 }).children(
                Text(h, "body")
                  .prop("numberOfLines", 1)
                  .children(recipes[recipe]?.title ?? ""),
                Text(h, "caption", "inkSecondary").children(
                  `${dayName(date, app)}, ${moment}`
                )
              ),
              Text(h, "caption", "inkSecondary").children(
                t(language, `planning.storage.${storage}`)
              )
            )
          );
      })
    ),
    Footnote(h).children(t(language, "planning.session.cool")),
    h.view
      .key("sources")
      .style({ paddingHorizontal: space.lg })
      .children(SourcesLink(h, { props: { look: "line" } })),
  ];
};

/** The session as one thread across every dish, in the order the hands do it. */
const Thread = (
  h: Look<Message>,
  {
    items,
    leaving,
    progress,
    session,
  }: {
    readonly session: CookingSession;
    readonly progress: Kept.Progress;
    readonly items: readonly ShoppingItem[];
    readonly leaving: boolean;
  }
) => {
  const { app } = h.reads;
  const { insets, language, os, scheme } = app;
  const { color, space } = theme(scheme);
  const { cookDate, id: batchId, recipes, steps } = session;
  const { minutes, runs } = timelineOf(steps);
  const done = Arr.filter(
    progress.checked,
    (place) => steps[place] !== undefined
  ).length;
  const next = Arr.findFirst(
    Arr.map(steps, (_, place) => place),
    (place) => !Arr.contains(progress.checked, place)
  ).pipe(Option.getOrNull);
  const bought = Arr.filter(items, ({ checked }) => checked).length;

  const heading = h.view.style({ gap: space.xxs }).children(
    h.view
      .style({
        alignItems: "center",
        flexDirection: "row",
        justifyContent: "space-between",
      })
      .children(
        Back(h),
        Text(h, "caption", "inkSecondary")
          .prop("maxFontSizeMultiplier", LARGEST_IN_BAR)
          .children(
            t(language, "planning.session.steps", { count: steps.length, done })
          )
      ),
    Heading(h, "title").children(
      t(language, "planning.session.title", { day: dayName(cookDate, app) })
    ),
    Text(h, "body", "inkSecondary").children(
      t(language, "planning.session.summary", {
        boxes: boxCount(session),
        dishes: Arr.join(
          Arr.map(recipes, ({ title }) => title),
          ", "
        ),
        duration: duration(minutes, app),
      })
    ),
    h.view
      .props({
        accessibilityLabel: t(language, "planning.session.progressA11y"),
        accessibilityValue: { max: steps.length, min: 0, now: done },
        accessible: true,
        role: "progressbar",
      })
      .style({
        backgroundColor: color.track,
        borderRadius: 2,
        height: 4,
        marginTop: space.sm,
        overflow: "hidden",
      })
      .children(
        h.view.style({
          backgroundColor: color.accent,
          borderRadius: 2,
          height: 4,
          width: `${(done / Math.max(1, steps.length)) * 100}%`,
        })
      ),
    items.length > 0 &&
      Tap(h, {
        id: "review",
        onPress: Message.PressedShopped({ batchId, shopped: false }),
      })
        .prop("accessibilityLabel", t(language, "planning.session.reviewA11y"))
        .style({
          alignSelf: "flex-start",
          justifyContent: "center",
          minHeight: 44,
        })
        .children(
          Text(h, "body", "accentText").children(
            t(language, "planning.session.review", {
              bought,
              total: items.length,
            })
          )
        )
  );

  return Body(h)
    .contentContainerStyle({
      // The capsule floats over the end of the list.
      paddingBottom: 110 + (os === "ios" ? 0 : insets.bottom),
    })
    .children(
      heading,
      Arr.map(runs, ({ during, steps: places }, at) =>
        h.view
          .key(String(at))
          .style({ gap: 6, marginTop: space.xl })
          .children(
            during &&
              Eyebrow(h)
                .style({ paddingHorizontal: space.lg })
                .children(t(language, "planning.session.whileCooking")),
            Group(h).children(
              Arr.map(places, (place, index) =>
                Step(h, {
                  index,
                  isNext: place === next,
                  place,
                  progress,
                  session,
                })
              )
            )
          )
      ),
      h.view
        .style({ gap: 6, marginTop: space.xl })
        .children(
          ...Boxes(h, session),
          h.view
            .style({ marginTop: space.xl })
            .children(CallOff(h, { batchId, disabled: leaving }))
        )
    );
};

/** The first of the two steps: what is still to buy. */
const ToBuy = (
  h: Look<Message>,
  {
    items,
    leaving,
    session: { id: batchId },
  }: {
    readonly session: CookingSession;
    readonly items: readonly ShoppingItem[];
    readonly leaving: boolean;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const bought = Arr.filter(items, ({ checked }) => checked).length;

  return [
    Body(h)
      .contentContainerStyle({ gap: space.xl, paddingBottom: 24 })
      .children(
        h.view.style({ gap: space.xxs }).children(
          Back(h),
          Eyebrow(h).children(t(language, "planning.session.shoppingStep")),
          Heading(h, "title").children(
            t(language, "planning.session.shoppingTitle")
          ),
          Text(h, "body", "inkSecondary").children(
            t(language, "planning.session.inCart", {
              bought,
              total: items.length,
            })
          )
        ),
        Shopping(h, items),
        CallOff(h, { batchId, disabled: leaving })
      ),
    BottomBar(h).children(
      Button(h, {
        id: "cook",
        label:
          bought === items.length
            ? t(language, "planning.session.gotEverything")
            : t(language, "planning.session.cook"),
        onPress: Message.PressedShopped({ batchId, shopped: true }),
      })
    ),
  ];
};

/**
 * A session being cooked: the long cooking goes in first, the chopping fills
 * its time, the boxes come last. What is ticked and the timers are the phone's:
 * leaving the page, or the app, changes none of them.
 */
const BatchSessionPageNoDeps = Native.component({
  name: "BatchSessionPage",
  model: Schema.Struct({
    /** Null until the clock is read. */
    now: Schema.NullOr(PhoneTime),
    /** Whether the phone said how far it is. */
    isRead: Schema.Boolean,
    kept: Schema.NullOr(Kept.Progress),
    leaving: Schema.Boolean,
    /** How often they answered whether the phone may ring. */
    answers: Schema.Int,
  }),
  message: Message,
  reads: { app: Ambient, person: SignedIn },
  queries: {
    cooking: {
      query: SavedCooking,
      args: ({ reads }) => ({ person: reads.person }),
    },
    outbox: { query: Waiting, args: () => ({}) },
    shopping: {
      query: SavedShopping,
      args: ({ reads }) => ({ person: reads.person }),
    },
  },
}).make({
  init: () => ({
    answers: 0,
    isRead: false,
    kept: null,
    leaving: false,
    now: null,
  }),
  subscriptions: () => [ticking((now) => Message.ToldNow({ now })), awake],
  update: {
    AnsweredCallOff: ($, { batchId, sure }) => {
      const { person } = $.reads;

      if (!sure) {
        return $.model;
      }

      const { current } = stateOf($.queries.cooking).pipe(
        Option.getOrElse(() => nothingCooking)
      );
      const dates = current?.id === batchId ? datesOf(current) : [];

      return $.evolve({ leaving: true }).run(
        Kitchen.Tell.make({
          days: Arr.map(dates, (date) => dayOf(person, date)),
          said: CallOffBatch.make({ batchId, person }),
        }).pipe(
          Command.match({
            // It is gone already, which is what was wanted.
            onFailure: ({ refused }) =>
              refused
                ? Message.CalledOff()
                : Message.Failed({ trouble: "server" }),
            onSuccess: () => Message.CalledOff(),
          })
        )
      );
    },
    AnsweredOnTime: ($, { allowed }) =>
      allowed ? $.evolve({ answers: Num.increment }) : $.model,
    AnsweredRing: ($, { asked }) =>
      (asked ? $.evolve({ answers: Num.increment }) : $).run(
        AskToRingOnTime.make({ language: $.reads.app.language }).pipe(
          Command.map((allowed) => Message.AnsweredOnTime({ allowed }))
        )
      ),
    // Straight back to the choices, so a new session starts from scratch.
    CalledOff: ($) => $.run(AppRoute.Week.replace().pipe(Command.asNoop)),
    Failed: ($, { trouble }) =>
      $.evolve({ leaving: false }).run(
        sayTrouble($.reads.app.language, trouble)
      ),
    Kept: ($) => $.model,
    PressedBack: ($) => $.run(Router.Back.make({}).pipe(Command.asNoop)),
    PressedCallOff: ($, { batchId }) => {
      const { language } = $.reads.app;

      return $.run(
        confirm({
          confirm: t(language, "planning.session.cancelAlert.confirm"),
          keep: t(language, "planning.session.cancelAlert.keep"),
          message: t(language, "planning.session.cancelAlert.message"),
          title: t(language, "planning.session.cancelAlert.title"),
        }).pipe(
          Command.map((pressed) =>
            Message.AnsweredCallOff({
              batchId,
              sure: Result.getOrUndefined(pressed) === "confirm",
            })
          )
        )
      );
    },
    PressedItem: ($, { checked, itemId }) =>
      $.run(
        Keep.make({
          drafts: [
            {
              write: CheckShoppingItem.make({
                checked,
                itemId,
                person: $.reads.person,
              }),
            },
          ],
        }).pipe(
          Command.match({
            onFailure: () => Message.Failed({ trouble: "unknown" }),
            onSuccess: () => Message.Kept(),
          })
        )
      ),
    PressedRetry: ($) => $.run(Reload.make({}).pipe(Command.asNoop)),
    PressedShopped: ($, { batchId, shopped }) => {
      const kept = {
        ...Kept.progressOf({ batchId, kept: $.model.kept }),
        shopped,
      };

      return $.evolve({ kept: () => kept }).run(
        Kept.KeepProgress.make({ person: $.reads.person, progress: kept })
      );
    },
    PressedStep: ($, { batchId, step }) => {
      const kept = Kept.toggled(
        Kept.progressOf({ batchId, kept: $.model.kept }),
        step
      );

      return $.evolve({ kept: () => kept }).run(
        Kept.KeepProgress.make({ person: $.reads.person, progress: kept })
      );
    },
    PressedTimer: ($, timer) => $.run(StartTimer.make(timer)),
    ReadProgress: ($, { progress }) =>
      // Once read, what is shown is ahead of what is stored.
      $.model.isRead
        ? $.model
        : $.evolve({ isRead: true, kept: () => progress }),
    StartedTimer: ($, { batchId, endsAt, step }) => {
      const progress = Kept.progressOf({ batchId, kept: $.model.kept });
      const kept = {
        ...progress,
        timers: Arr.append(
          Arr.filter(progress.timers, (one) => one.step !== step),
          { endsAt, step }
        ),
      };

      return $.evolve({ kept: () => kept }).run(
        Kept.KeepProgress.make({ person: $.reads.person, progress: kept }),
        AskToRing.make({}).pipe(
          Command.map((asked) => Message.AnsweredRing({ asked }))
        )
      );
    },
    ToldNow: ($, { now }) => {
      const told = $.evolve({ now: () => now });

      return $.model.isRead
        ? told
        : told.run(
            Kept.ReadProgress.make({ person: $.reads.person }).pipe(
              Command.map((progress) => Message.ReadProgress({ progress }))
            )
          );
    },
  },
  view: (h, { answers, isRead, kept, leaving, now }) => {
    const { person } = h.reads;
    const { insets, language, scheme } = h.reads.app;
    const { color } = theme(scheme);
    const { cooking, outbox, shopping } = h.queries;
    const page = h.view.style({ backgroundColor: color.background, flex: 1 });

    if (now === null || !isRead || AsyncResult.isInitial(cooking)) {
      return page.children(Body(h).children(Back(h)));
    }

    const session = currentAt({
      cooking: stateOf(cooking).pipe(Option.getOrElse(() => nothingCooking)),
      now: now.now,
    });

    if (session === null) {
      return page.children(
        Body(h).children(
          Back(h),
          !leaving &&
            (isUnreached(cooking)
              ? Unreached(h, { onRetry: Message.PressedRetry() })
              : Heading(h, "title").children(
                  t(language, "planning.session.none")
                ))
        )
      );
    }

    const progress = Kept.progressOf({ batchId: session.id, kept });
    const items = openFirst(
      Arr.filter(
        shoppingOf({ outbox, person, shopping }).items,
        ({ batchId }) => batchId === session.id
      )
    );

    const timers = timersOf({ progress, session });
    const alerts = TimerAlerts(h, {
      props: { alerts: alertsOf({ language, timers }), answers },
    });

    if (!progress.shopped && items.length > 0) {
      return page.children(
        alerts,
        ToBuy(h, { items, leaving, session }),
        UnderClock(h)
      );
    }

    return page.children(
      alerts,
      Thread(h, { items, leaving, progress, session }),
      UnderClock(h),
      Arr.isArrayNonEmpty(timers) &&
        TimerCapsule(h, {
          onEmit: {
            Done: ({ step }) =>
              Message.PressedStep({ batchId: session.id, step }),
          },
          props: { bottom: insets.bottom + 8, timers },
        })
    );
  },
});

export const BatchSessionPage = BatchSessionPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      AskToRingLive,
      AskToRingOnTimeLive,
      Kept.layer,
      Kitchen.layer
    )
  )
);
