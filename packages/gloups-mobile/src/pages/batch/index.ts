import * as Native from "@effect/ui-native/Native";
import { SavedCooking, SavedShopping, stateOf } from "@gloups/client/saved";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { CallOffBatch } from "@gloups/domain/Kitchen/CallOffBatch.command";
import { ConfirmBatch } from "@gloups/domain/Kitchen/ConfirmBatch.command";
import {
  type CookingState,
  draftAt,
  nothingCooking,
} from "@gloups/domain/Kitchen/Cooking.state";
import {
  type CookingSession,
  datesOf,
  type SessionRequest,
} from "@gloups/domain/Kitchen/CookingSession";
import { KitchenRunId, runName } from "@gloups/domain/Kitchen/KitchenRun.id";
import {
  type RunState,
  unasked,
} from "@gloups/domain/Kitchen/KitchenRun.state";
import {
  nothingToBuy,
  type ShoppingState,
} from "@gloups/domain/Kitchen/Shopping.state";
import { FRIDGE_DAYS } from "@gloups/domain/rules/batch";
import { linesToBuy } from "@gloups/domain/rules/shopping";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Option from "effect/Option";
import { isTagged } from "effect/Predicate";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { dayName } from "#cards/planned";
import { SourcesLink } from "#cards/SourcesLink";
import { CookingLoader } from "#drawings/Cooking";
import { formatFreeAgain } from "#format/format";
import { t } from "#i18n/index";
import { BottomBar } from "#kit/BottomBar";
import { Button } from "#kit/Button";
import { DishArt } from "#kit/DishArt";
import { Group } from "#kit/Group";
import { Icon } from "#kit/Icon";
import { Scroll } from "#kit/Scroll";
import { Sheet } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Eyebrow, Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import {
  boxCount,
  type BoxedDay,
  boxedDays,
  dishCount,
  duration,
  momentOf,
  shortDay,
  span,
  storageDays,
  timelineOf,
} from "#plans/batch";
import * as Kitchen from "#plans/commands";
import {
  cookingLines,
  CookingPlace,
  Footnote,
  Notice,
  sayTrouble,
} from "#plans/components/parts";
import { Recipe } from "#plans/components/Recipe";
import {
  AskFailure,
  AskForMeals,
  breakdownOf,
  KitchenRuns,
  KitchenWish,
  latestBatchRun,
  NamedQuestion,
} from "#plans/runs";
import { BoxedMoment } from "#plans/week";
import { SignedIn } from "#session/components/SignedIn";
import { PhoneTime, ticking } from "#sync/clock";

import { AppRoute } from "../../routes.ts";

/** About how long one dish of a session takes to write, for the bar to keep pace. */
const DISH_MS = 25_000;

const Message = UiSchema.TaggedEnum({
  ToldNow: { now: PhoneTime },
  PressedDish: { title: Schema.String },
  PressedSwap: { index: Schema.Int },
  PressedAgain: {},
  Began: { run: KitchenRunId },
  Refused: { reason: AskFailure, run: KitchenRunId, wish: KitchenWish },
  /** The question is being answered while the page is open. */
  SawWriting: {},
  /** The sessions or the list changed. */
  SawSheets: {},
  PressedConfirm: {},
  Confirmed: { batchId: Schema.String },
  WaitedEnough: {},
  PressedRestart: {},
  Restarted: {},
  Failed: { trouble: Schema.Literals(["server", "unknown"]) },
  PressedWeek: {},
  PressedClose: {},
});
type Message = typeof Message.Type;

const toWeek = AppRoute.Week.replace().pipe(Command.asNoop);
const toSession = AppRoute.BatchSession.replace().pipe(Command.asNoop);

/** How long the boxes and the shopping of a session may take to show. */
const PLACED_WITHIN = "5 seconds";
const WaitForBoxes = Command.make("BatchPage.waitForBoxes", {}, () =>
  Effect.as(Effect.sleep(PLACED_WITHIN), Message.WaitedEnough())
);

const isBoxed = Schema.is(BoxedMoment);

/** The same session again, for the same week and the same boxes. */
const sameAgain = ({
  cookDate,
  inBox,
  people,
  slots,
}: SessionRequest): KitchenWish => ({
  _tag: "Batch",
  cookDate,
  inBox,
  people,
  slots: Arr.flatMap(slots, ({ date, mealType }) =>
    isBoxed(mealType) ? [{ date, mealType }] : []
  ),
});

interface Sheets {
  readonly cooking: CookingState;
  readonly shopping: ShoppingState;
}

/** Whether a session said yes to can open: it is there, and what it needs is on the list. */
const isPlaced = ({
  batchId,
  cooking: { current },
  shopping: { items, pantry },
}: Sheets & { readonly batchId: string }): boolean =>
  current?.id === batchId &&
  (linesToBuy(current.shopping, [], pantry).length === 0 ||
    Arr.some(items, (item) => item.batchId === batchId));

/** Opens the session just said yes to, once its boxes and its shopping show. */
const towardsSession = (said: Parameters<typeof isPlaced>[0]) =>
  isPlaced(said) ? toSession : WaitForBoxes.make({});

const agreedOn = (batchId: string) =>
  ({ confirmed: () => batchId, leaving: true }) as const;

const TROUBLES = {
  error: "planning.batch.error",
  quota: "planning.quotaWeek",
  usedUp: "common.usedUp",
} as const;

type Status =
  | { readonly _tag: "Composing"; readonly run: RunState }
  | { readonly _tag: "Ready"; readonly draft: CookingSession }
  | { readonly _tag: "Nothing" };

/** What the page shows, from what the server says and what was asked here. */
const statusOf = ({
  cooking,
  now,
  result,
  run,
  watched,
}: {
  readonly cooking: CookingState;
  readonly now: number;
  readonly run: string | null;
  readonly watched: string | null;
  readonly result: AsyncResult.AsyncResult<RunState, unknown>;
}): Status => {
  const draft = draftAt({ cooking, now });
  const said = AsyncResult.value(result);
  const { status } = Option.getOrElse(said, () => unasked);
  const composing: Status = {
    _tag: "Composing",
    run: Option.getOrElse(said, () => unasked),
  };

  if (run !== null) {
    // Asked here, or seen here being written: what is shown is the answer to it.
    const isAwaited = run === watched;
    const isOnItsWay =
      status === "writing" ||
      (status === "unasked" && (isAwaited || draft === null)) ||
      // Written, and the sheet of the sessions is a moment behind.
      (status === "done" && isAwaited && draft?.writtenBy !== runName(run));

    if (isOnItsWay) {
      return composing;
    }
  }

  return draft === null ? { _tag: "Nothing" } : { _tag: "Ready", draft };
};

/** The dishes as they are written, then the plan, while a session is composed. */
const Composing = (
  h: Look<Message>,
  {
    away,
    draft,
    run,
  }: {
    readonly run: RunState;
    readonly away: boolean;
    /** The session a dish is written for. */
    readonly draft: CookingSession | null;
  }
) => {
  const { language } = h.reads.app;
  const { parts, wish } = run;
  const written = Arr.flatMap(parts, (part) =>
    isTagged(part, "Dish") ? [part.recipe] : []
  );
  const dishes = isTagged(wish, "Batch")
    ? dishCount(wish.slots)
    : isTagged(wish, "Dish")
      ? 1
      : 2;
  const people = isTagged(wish, "Batch") ? wish.people : draft?.people;
  const missing = Math.max(0, dishes - written.length);

  return [
    CookingLoader(h, {
      props: {
        caption:
          missing > 0
            ? t(language, "planning.batch.dishesProgress", {
                done: written.length,
                total: dishes,
              })
            : t(language, "planning.batch.plan"),
        done: Math.min(written.length, dishes),
        lines: away
          ? [t(language, "planning.batch.recovering")]
          : cookingLines(language),
        stepMs: DISH_MS,
        total: dishes + 1,
      },
    }),
    Group(h).children(
      Arr.map(written, (dish, index) => Recipe(h, { dish, index, people })),
      missing === 0
        ? CookingPlace(h, {
            id: "plan",
            index: 0,
            label: t(language, "planning.batch.planSkeleton"),
            size: 48,
          })
        : Arr.makeBy(missing, (index) =>
            CookingPlace(h, { id: `dish ${index}`, index, size: 48 })
          )
    ),
  ];
};

/** The days the fridge serves, and those to take a box out of the freezer for. */
const Storage = (h: Look<Message>, { boxes }: CookingSession) => {
  const { app } = h.reads;
  const { hairline, language, scheme } = app;
  const { color, space } = theme(scheme);
  const { freezer, fridge } = storageDays(boxes);

  const row = (icon: "fridge" | "snowflake", label: string, days: string) =>
    h.view
      .style({
        alignItems: "center",
        flexDirection: "row",
        gap: space.md,
        marginLeft: space.lg,
        minHeight: 44,
        paddingRight: space.lg,
      })
      .children(
        Icon({ color: color.inkSecondary, name: icon, size: 17 }),
        Text(h, "body").style({ flex: 1 }).children(label),
        Text(h, "body", "inkSecondary").children(days)
      );

  return Group(h)
    .style({ marginTop: space.sm })
    .children(
      fridge.length > 0 &&
        row(
          "fridge",
          t(language, "planning.storage.fridge"),
          span(fridge, app)
        ),
      freezer.length > 0 &&
        row(
          "snowflake",
          t(language, "planning.storage.freezer"),
          t(language, "planning.batch.takeOut", { days: span(freezer, app) })
        ).style({
          borderTopColor: color.line,
          borderTopWidth: fridge.length > 0 ? hairline : 0,
        })
    );
};

/** A box is for the moment it was dealt to, one of those a session fills. */
const boxedAt = ({ dish, mealType }: BoxedDay["boxes"][number]): BoxedMoment =>
  isBoxed(mealType) ? mealType : momentOf(dish);

/** A day of the week the session fills, its boxes one above the other. */
const DayColumn = (h: Look<Message>, { boxes, date }: BoxedDay) => {
  const { app } = h.reads;
  const { language, locale, scheme } = app;
  const { color, space } = theme(scheme);
  const spoken = Arr.map(boxes, (box) =>
    Arr.join(
      [
        t(language, `planning.batch.moment.${boxedAt(box)}`),
        box.dish.title,
        ...(box.storage === "freezer"
          ? [t(language, "planning.batch.freezerTag")]
          : []),
      ],
      ", "
    )
  );

  return h.view
    .key(date)
    .props({
      accessibilityLabel: t(language, "planning.batch.dayA11y", {
        boxes: Arr.join(spoken, t(language, "planning.batch.boxSeparator")),
        day: dayName(date, app),
      }),
      accessible: true,
    })
    .style({ alignItems: "center", flex: 1, gap: space.xs })
    .children(
      Text(h, "caption", "inkSecondary")
        .props({ maxFontSizeMultiplier: 1.2, numberOfLines: 1 })
        .children(shortDay(date, locale)),
      Arr.map(boxes, ({ dish, mealType, storage }) =>
        h.view
          .key(mealType)
          .style({
            borderColor:
              storage === "freezer" ? color.inkTertiary : "transparent",
            borderRadius: 10,
            borderWidth: 2,
            opacity: storage === "freezer" ? 0.7 : 1,
          })
          .children(
            DishArt(h, { mealType, radius: 8, size: 34, title: dish.title })
          )
      )
    );
};

const Proposal = (
  h: Look<Message>,
  {
    draft,
    open,
  }: { readonly draft: CookingSession; readonly open: readonly string[] }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const { boxes, people, recipes, slots } = draft;
  const free = slots.length - boxes.length;

  return [
    Group(h)
      .key("dishes")
      .children(
        Arr.map(recipes, (dish, index) =>
          Recipe(h, {
            dish,
            index,
            people,
            whole: {
              isOpen: Arr.contains(open, dish.title),
              onSwap: Message.PressedSwap({ index }),
              onToggle: Message.PressedDish({ title: dish.title }),
              session: draft,
            },
          })
        )
      ),
    h.view
      .key("week")
      .style({ gap: 6 })
      .children(
        Eyebrow(h)
          .style({ paddingHorizontal: space.lg })
          .children(t(language, "planning.batch.yourWeek")),
        Group(h)
          .style({
            flexDirection: "row",
            paddingHorizontal: space.sm,
            paddingVertical: space.md,
          })
          .children(Arr.map(boxedDays(draft), (day) => DayColumn(h, day))),
        Storage(h, draft),
        Footnote(h).children(
          Arr.join(
            [
              t(language, "planning.batch.storageNote", { days: FRIDGE_DAYS }),
              ...(free > 0
                ? [t(language, "planning.batch.freeMeals", { count: free })]
                : []),
            ],
            " "
          )
        ),
        h.view
          .style({ paddingHorizontal: space.lg })
          .children(SourcesLink(h, { props: { look: "line" } }))
      ),
  ];
};

/** What the proposal comes to once it is written, or what the page is for before. */
const Summary = (h: Look<Message>, draft: CookingSession | null) => {
  const { app } = h.reads;
  const { language, scheme } = app;

  if (draft === null) {
    return Text(h, "body", "inkSecondary").children(
      t(language, "planning.batch.intro")
    );
  }

  return h.view.children(
    Text(h, "body", "inkSecondary").children(
      t(language, "planning.batch.summary", {
        boxes: boxCount(draft),
        day: dayName(draft.cookDate, app),
        // The time its steps take, as the session will say it.
        duration: duration(timelineOf(draft.steps).minutes, app),
      })
    ),
    draft.inBox &&
      Text(h, "caption", "inkSecondary")
        .style({ marginTop: theme(scheme).space.xs })
        .children(t(language, "planning.batch.inBox"))
  );
};

/** Yes, another proposal, or other choices. */
const Answers = (
  h: Look<Message>,
  { isLeaving }: { readonly isLeaving: boolean }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);

  return [
    Button(h, {
      id: "confirm",
      label: t(language, "planning.batch.confirm"),
      loading: isLeaving,
      onPress: Message.PressedConfirm(),
    }),
    h.view
      .style({
        flexDirection: "row",
        columnGap: space.xxl,
        flexWrap: "wrap",
        justifyContent: "center",
      })
      .children(
        Tap(h, {
          disabled: isLeaving,
          id: "again",
          onPress: Message.PressedAgain(),
        })
          .prop("accessibilityLabel", t(language, "planning.batch.another"))
          .style({ justifyContent: "center", minHeight: 44 })
          .children(
            Text(h, "label", "accentText").children(
              t(language, "planning.batch.another")
            )
          ),
        Tap(h, {
          disabled: isLeaving,
          id: "restart",
          onPress: Message.PressedRestart(),
        })
          .prop("accessibilityLabel", t(language, "planning.batch.restartA11y"))
          .style({ justifyContent: "center", minHeight: 44 })
          .children(
            Text(h, "label", "inkSecondary").children(
              t(language, "planning.batch.restart")
            )
          )
      ),
  ];
};

const began = (wish: KitchenWish) =>
  ({
    asking: true,
    failure: () => null,
    watched: () => null,
    wish: () => wish,
  }) as const;

const ask = ({ wish, ...asker }: Parameters<typeof AskForMeals.make>[0]) =>
  AskForMeals.make({ ...asker, wish }).pipe(
    Command.match({
      onFailure: ({ reason, run }) => Message.Refused({ reason, run, wish }),
      onSuccess: (run) => Message.Began({ run }),
    })
  );

type Lost = typeof NamedQuestion.Type | null;

/** The run of this very question, if its answer was lost. */
const sameLost = (lost: Lost, wish: KitchenWish): KitchenRunId | null =>
  lost !== null && Equal.equals(lost.wish, wish) ? lost.run : null;

/** The run the page shows: the latest, or the one asked here before the sheet knows it. */
const followed = (
  asked: KitchenRunId | null,
  { runs }: CookingState
): KitchenRunId | null =>
  asked !== null && !Arr.contains(runs, asked) ? asked : latestBatchRun(runs);

const cookingIn = (
  result: Parameters<typeof stateOf<CookingState>>[0]
): CookingState => stateOf(result).pipe(Option.getOrElse(() => nothingCooking));

interface Queries {
  readonly answer: AsyncResult.AsyncResult<RunState, unknown>;
  readonly cooking: Parameters<typeof cookingIn>[0];
  readonly shopping: Parameters<typeof stateOf<ShoppingState>>[0];
}

const sheetsIn = ({ cooking, shopping }: Queries): Sheets => ({
  cooking: cookingIn(cooking),
  shopping: stateOf(shopping).pipe(Option.getOrElse(() => nothingToBuy)),
});

/**
 * What to ask for to get another session for the same boxes: those of the last
 * question about one, and never of an older proposal nobody answered. Null when
 * nobody knows them.
 */
const repeatOf = (
  { lost, now, run }: Pick<typeof Model.Type, "lost" | "now" | "run">,
  { answer, cooking }: Pick<Queries, "answer" | "cooking">
): KitchenWish | null => {
  if (lost !== null && isTagged(lost.wish, "Batch")) {
    return lost.wish;
  }

  const said = answer.pipe(
    AsyncResult.value,
    Option.map(({ wish }) => wish),
    Option.getOrNull
  );

  if (isTagged(said, "Batch")) {
    return sameAgain(said);
  }

  const held = cookingIn(cooking);
  const draft = now === null ? null : draftAt({ cooking: held, now: now.now });
  const latest = followed(run, held);
  const isOfDraft =
    draft !== null &&
    (isTagged(said, "Dish")
      ? said.batchId === draft.id
      : latest === null || runName(latest) === draft.writtenBy);

  return isOfDraft ? sameAgain(draft) : null;
};

const Model = Schema.Struct({
  /** Null until the clock is read. */
  now: Schema.NullOr(PhoneTime),
  /** The dishes shown in full, by title. */
  open: Schema.Array(Schema.String),
  /** What was last asked here, and whether the question is still on its way. */
  wish: Schema.NullOr(KitchenWish),
  asking: Schema.Boolean,
  /** The question asked here, for as long as the sheet does not know it. */
  run: Schema.NullOr(KitchenRunId),
  /** The question whose answer this page waits for. */
  watched: Schema.NullOr(KitchenRunId),
  failure: Schema.NullOr(AskFailure),
  /** A question whose answer was lost: asked again, it is the same one. */
  lost: Schema.NullOr(NamedQuestion),
  /** The session was said yes to, or is being thrown away. */
  leaving: Schema.Boolean,
  /** The session said yes to here, even if nobody heard the reply. */
  agreed: Schema.NullOr(Schema.String),
  /** The same, once the server has it. */
  confirmed: Schema.NullOr(Schema.String),
});

/**
 * A batch session read over before it is said yes to: its dishes, each one
 * swappable, and the week its boxes fill. The week and the cooking day are
 * chosen on the week page; saying yes plans every box and fills the list.
 */
const BatchPageNoDeps = Native.component({
  name: "BatchPage",
  model: Model,
  message: Message,
  reads: { app: Ambient, person: SignedIn },
  queries: {
    answer: {
      query: KitchenRuns,
      args: ({ model, queries }) => {
        const run = followed(model.run, cookingIn(queries.cooking));

        return run === null ? undefined : { run };
      },
      dropPrevious: true,
      onChange: (result) =>
        AsyncResult.isSuccess(result) && result.value.status === "writing"
          ? Message.SawWriting()
          : undefined,
    },
    cooking: {
      query: SavedCooking,
      args: ({ reads }) => ({ person: reads.person }),
      onChange: () => Message.SawSheets(),
    },
    shopping: {
      query: SavedShopping,
      args: ({ reads }) => ({ person: reads.person }),
      onChange: () => Message.SawSheets(),
    },
  },
}).make({
  init: () => ({
    agreed: null,
    asking: false,
    confirmed: null,
    failure: null,
    leaving: false,
    lost: null,
    now: null,
    open: [],
    run: null,
    watched: null,
    wish: null,
  }),
  subscriptions: () => [ticking((now) => Message.ToldNow({ now }))],
  update: {
    Began: ($, { run }) =>
      $.evolve({
        asking: false,
        lost: () => null,
        run: () => run,
        watched: () => run,
      }),
    Confirmed: ($, { batchId }) => {
      // The sheet of the sessions said so before the reply did.
      if ($.model.confirmed !== null) {
        return $.model;
      }

      return $.evolve(agreedOn(batchId)).run(
        towardsSession({ batchId, ...sheetsIn($.queries) })
      );
    },
    Failed: ($, { trouble }) =>
      $.evolve({ leaving: false }).run(
        sayTrouble($.reads.app.language, trouble)
      ),
    PressedAgain: ($) => {
      const wish = repeatOf($.model, $.queries);

      return wish === null || $.model.asking || $.model.leaving
        ? $.model
        : $.evolve(began(wish)).run(
            ask({
              again: sameLost($.model.lost, wish),
              language: $.reads.app.language,
              person: $.reads.person,
              wish,
            })
          );
    },
    PressedClose: ($) => $.run(Router.Back.make({}).pipe(Command.asNoop)),
    PressedConfirm: ($) => {
      const { person } = $.reads;
      const { language } = $.reads.app;
      const { draft } = cookingIn($.queries.cooking);

      if (draft === null || $.model.leaving) {
        return $.model;
      }

      const batchId = draft.id;

      return $.evolve({ agreed: () => batchId, leaving: true }).run(
        Kitchen.Tell.make({
          days: Arr.map(datesOf(draft), (date) => dayOf(person, date)),
          said: ConfirmBatch.make({ batchId, language, person }),
        }).pipe(
          Command.match({
            onFailure: ({ refused }) =>
              Message.Failed({ trouble: refused ? "unknown" : "server" }),
            onSuccess: () => Message.Confirmed({ batchId }),
          })
        )
      );
    },
    PressedDish: ($, { title }) =>
      $.evolve({
        open: (open) =>
          Arr.contains(open, title)
            ? Arr.filter(open, (one) => one !== title)
            : Arr.append(open, title),
      }),
    PressedRestart: ($) => {
      const { draft } = cookingIn($.queries.cooking);

      if (draft === null || $.model.leaving) {
        return $.model;
      }

      return $.evolve({ leaving: true }).run(
        Kitchen.Tell.make({
          days: [],
          said: CallOffBatch.make({
            batchId: draft.id,
            person: $.reads.person,
          }),
        }).pipe(
          Command.match({
            // It is gone already, which is what was wanted.
            onFailure: ({ refused }) =>
              refused
                ? Message.Restarted()
                : Message.Failed({ trouble: "server" }),
            onSuccess: () => Message.Restarted(),
          })
        )
      );
    },
    PressedSwap: ($, { index }) => {
      const { draft } = cookingIn($.queries.cooking);

      if (draft === null || $.model.asking || $.model.leaving) {
        return $.model;
      }

      const wish = { _tag: "Dish", batchId: draft.id, index } as const;

      return $.evolve(began(wish)).run(
        ask({
          again: sameLost($.model.lost, wish),
          language: $.reads.app.language,
          person: $.reads.person,
          wish,
        })
      );
    },
    PressedWeek: ($) => $.run(toWeek),
    Refused: ($, { reason, run, wish }) =>
      $.evolve({
        asking: false,
        failure: () => reason,
        lost: () => (reason === "error" ? { run, wish } : null),
      }),
    Restarted: ($) => $.run(toWeek),
    SawSheets: ($) => {
      const { agreed, confirmed, watched } = $.model;
      const sheets = sheetsIn($.queries);
      const { current, draft } = sheets.cooking;

      if (confirmed !== null) {
        return isPlaced({ batchId: confirmed, ...sheets })
          ? $.run(toSession)
          : $.model;
      }

      if (agreed !== null && current?.id === agreed) {
        return $.evolve(agreedOn(agreed)).run(
          towardsSession({ batchId: agreed, ...sheets })
        );
      }

      // The answer is here: from now on the page shows what becomes of it.
      return watched !== null && draft?.writtenBy === runName(watched)
        ? $.evolve({ watched: () => null })
        : $.model;
    },
    SawWriting: ($) => {
      const run = followed($.model.run, cookingIn($.queries.cooking));

      return $.evolve({ watched: () => run });
    },
    ToldNow: ($, { now }) => $.evolve({ now: () => now }),
    WaitedEnough: ($) => $.run(toSession),
  },
  view: (h, model) => {
    const { language, scheme } = h.reads.app;
    const { space } = theme(scheme);
    const { asking, confirmed, failure, leaving, now, open, watched } = model;
    const { answer } = h.queries;
    const cooking = cookingIn(h.queries.cooking);
    const onClose = Message.PressedClose();
    const page = Scroll(h, { sheet: true }).contentContainerStyle({
      gap: space.xl,
      paddingBottom: 24,
      paddingTop: space.xs,
    });

    if (now === null || AsyncResult.isInitial(h.queries.cooking)) {
      return Sheet(h, { children: page, onClose });
    }

    const run = followed(model.run, cooking);
    const status = statusOf({
      cooking,
      now: now.now,
      result: answer,
      run,
      watched,
    });
    // Said yes to a moment ago, it is no proposal any more.
    const { current } = cooking;
    const proposal = isTagged(status, "Ready")
      ? status.draft
      : confirmed !== null && current?.id === confirmed
        ? current
        : null;
    const ended = answer.pipe(
      AsyncResult.value,
      Option.filter(
        (one) => one.status === "failed" || one.status === "cancelled"
      ),
      Option.getOrNull
    );
    const trouble =
      failure ??
      (ended !== null && (watched === run || proposal === null)
        ? breakdownOf(ended)
        : null);
    const isComposing = asking || isTagged(status, "Composing");
    const canRepeat =
      (trouble === "error" || trouble === "usedUp") &&
      repeatOf(model, h.queries) !== null;

    const heading = h.view
      .style({ gap: space.xxs })
      .children(
        Heading(h, "title").children(t(language, "planning.batch.title")),
        Summary(h, isComposing ? null : proposal)
      );

    if (isComposing) {
      const answered =
        asking || !isTagged(status, "Composing") ? unasked : status.run;

      return Sheet(h, {
        children: page.children(
          heading,
          Composing(h, {
            away: AsyncResult.isSuccess(answer)
              ? answer.waiting
              : !asking && watched !== run,
            draft: cooking.draft,
            run: {
              ...answered,
              wish: answered.wish ?? model.wish,
            },
          })
        ),
        onClose,
      });
    }

    return Sheet(h, {
      children: [
        page.children(
          heading,
          trouble !== null &&
            Notice(h, "ink").children(
              t(language, TROUBLES[trouble], {
                time: formatFreeAgain(now.now, h.reads.app),
              })
            ),
          proposal !== null && Proposal(h, { draft: proposal, open })
        ),
        proposal !== null &&
          BottomBar(h).children(Answers(h, { isLeaving: leaving })),
        proposal === null &&
          !leaving &&
          BottomBar(h).children(
            Button(h, {
              id: "next",
              label: canRepeat
                ? t(language, "common.retry")
                : t(language, "planning.batch.chooseWeek"),
              onPress: canRepeat
                ? Message.PressedAgain()
                : Message.PressedWeek(),
            })
          ),
      ],
      onClose,
    });
  },
});

export const BatchPage = BatchPageNoDeps.pipe(Component.provide(Kitchen.layer));
