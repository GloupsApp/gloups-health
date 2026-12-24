import * as AccessibilityInfo from "@effect/ui-native/kit/AccessibilityInfo";
import * as Alert from "@effect/ui-native/kit/Alert";
import * as Keyboard from "@effect/ui-native/kit/Keyboard";
import * as Native from "@effect/ui-native/Native";
import type { NativeNode } from "@effect/ui-native/NativeHost";
import { GloupsUI } from "@gloups/client/GloupsUI";
import { SavedMe } from "@gloups/client/saved";
import { Waiting } from "@gloups/client/waiting";
import type { ThreadTurn } from "@gloups/domain/Coach/Conversation.view";
import { TurnId, turnOf } from "@gloups/domain/Coach/Turn.id";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { PersonId } from "@gloups/domain/Person.id";
import { dayKey, Instant } from "@gloups/domain/rules/calendar";
import type { Language } from "@gloups/domain/rules/language";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import { uuidV4Unsafe } from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Query from "effect/ui/Query";
import * as Renderer from "effect/ui/Renderer";
import * as Router from "effect/ui/Router";
import * as Subscription from "effect/ui/Subscription";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { AskTurn, AskTurnLive, Refused } from "#coach/AskTurn";
import { Answer } from "#coach/components/Answer";
import { Compass } from "#coach/components/Compass";
import { Composer, Field, withKeyboard } from "#coach/components/Composer";
import { Header } from "#coach/components/Header";
import { Notice } from "#coach/components/Notice";
import { Suggestions } from "#coach/components/Suggestions";
import { Turn } from "#coach/components/Turn";
import { Errand, errandsOn, monthsFor } from "#coach/errands";
import {
  booksOf,
  entriesOf,
  isPassing,
  leverOf,
  remainingOf,
  turnsOf,
} from "#coach/queries";
import {
  asks,
  canAsk,
  clears,
  hears,
  isBusy,
  MAX_LENGTH,
  Moment,
  newTalk,
  refused,
  shownTurns,
  Talk,
} from "#coach/talk";
import { isUnanswered, stampsOf } from "#coach/thread";
import { t } from "#i18n/index";
import { Scroll } from "#kit/Scroll";
import { Text } from "#kit/Text";
import { theme } from "#kit/theme";
import { SignedIn } from "#session/components/SignedIn";
import { phoneZone, returns } from "#sync/moments";

import { AppRoute } from "../routes.ts";
import { Unavailable } from "./Unavailable.ts";

const Message = UiSchema.TaggedEnum({
  Ticked: { moment: Moment },
  /** The conversation says something new. */
  Heard: {},
  /** It cannot be followed for now. */
  Lost: {},
  FoundDays: {},
  Typed: { text: Schema.String },
  PressedSend: {},
  Asked: { text: Schema.String },
  /** The person has a sentence to finish. */
  Drafted: { text: Schema.String },
  /** The question has a name to go under. */
  Named: { turn: TurnId },
  Taken: {},
  Refused: { reason: Refused.fields.reason },
  PressedMenu: {},
  ChoseNew: {},
  ConfirmedNew: {},
  /** The server did not clear it. */
  NotCleared: {},
  PressedNote: { turn: TurnId },
  Noted: { turn: TurnId },
  NotNoted: { turn: TurnId, quota: Schema.Boolean },
  PressedUndo: { askedAt: Instant, mealId: Schema.String },
  /** Do this to a meal, wherever it is. */
  Sent: { errand: Errand },
  GaveUp: { errand: Errand },
  PressedReload: {},
  PressedPaywall: {},
  PressedClose: {},
  KeyboardMoved: { height: Schema.NullOr(Schema.Finite) },
  /** What is said takes more room, or less. */
  Grew: { height: Schema.Finite },
  /** The conversation is drawn, or the keyboard takes room from it or gives it back. */
  Resized: { height: Schema.Finite },
  Followed: {},
  Dragged: { toEnd: Schema.Boolean },
});
type Message = typeof Message.Type;

const Model = Schema.Struct({
  ...Talk.fields,
  keyboard: Schema.NullOr(Schema.Finite),
  /** Whether the end stays in view as words arrive. A drag away from it stops that. */
  following: Schema.Boolean,
  /** A move to the end is about to be made. */
  moving: Schema.Boolean,
  /** The keyboard moved, and the conversation has not its new height yet. */
  resizing: Schema.Boolean,
  /** How high all that is said is, in points. */
  contentHeight: Schema.Finite,
});
type Model = typeof Model.Type;

const Conversation = Native.ref("coach's conversation");

const inConversation = Effect.fnUntraced(function* (
  move: (host: Native.Host["Service"], node: NativeNode) => void
) {
  const refs = yield* Renderer.Refs;
  const host = yield* Native.Host;
  const conversation = yield* refs.lookup(Conversation);
  Option.map(conversation, (node) => {
    move(host, node);
  });
});

/** Moves to the end, at most once every quarter of a second while words arrive. */
const MoveToEnd = Command.make("CoachPage.moveToEnd", {}, () =>
  inConversation((host, node) => {
    host.scrollToEnd(node, true);
  }).pipe(Effect.delay("250 millis"), Effect.as(Message.Followed()))
);

/** Shows the end at once, as the page opens. */
const JumpToEnd = Command.make("CoachPage.jumpToEnd", {}, () =>
  inConversation((host, node) => {
    host.scrollToEnd(node, false);
  }).pipe(Effect.as(Component.noop))
);

/**
 * Keeps the end in view while the conversation changes height. Native reaches
 * the new height little by little, with the keyboard, and until then takes the
 * old end for the end: so it is told where to go, and again once it is there,
 * for Android stops at the old end.
 */
const MoveWithKeyboard = Command.make(
  "CoachPage.moveWithKeyboard",
  { args: { end: Schema.Finite, animated: Schema.Boolean }, mode: "switch" },
  Effect.fnUntraced(function* ({ animated, end }) {
    yield* inConversation((host, node) => {
      host.scrollTo(node, 0, end, animated);
    });
    yield* Effect.sleep("300 millis");
    yield* inConversation((host, node) => {
      host.scrollToEnd(node, animated);
    });

    return Component.noop;
  })
);

const Focus = Command.make(
  "CoachPage.focus",
  {},
  Effect.fnUntraced(function* () {
    const refs = yield* Renderer.Refs;
    const host = yield* Native.Host;
    const field = yield* refs.lookup(Field);
    Option.map(field, host.focus);

    return Component.noop;
  })
);

const NameQuestion = Command.make(
  "CoachPage.nameQuestion",
  { args: { person: PersonId } },
  ({ person }) =>
    Effect.sync(() => Message.Named({ turn: turnOf(person, uuidV4Unsafe()) }))
);

const NameUndo = Command.make(
  "CoachPage.nameUndo",
  { args: { askedAt: Instant, mealId: Schema.String } },
  (meal) =>
    Effect.sync(() =>
      Message.Sent({
        errand: { ...meal, _tag: "Undo", commandId: uuidV4Unsafe() },
      })
    )
);

/** A meal no month knows of may be gone: its row must not say so for ever. */
const GiveUp = Command.make(
  "CoachPage.giveUp",
  { args: { errand: Errand } },
  ({ errand }) =>
    Effect.as(Effect.sleep("10 seconds"), Message.GaveUp({ errand }))
);

/** Follows again all that a lost connection had stopped. */
const LookAgain = Command.make(
  "CoachPage.lookAgain",
  { args: { afterMs: Schema.Int }, mode: "switch" },
  ({ afterMs }) =>
    Query.invalidate(
      GloupsUI.Conversation,
      GloupsUI.CoachTurnSheet,
      GloupsUI.MonthBook
    ).pipe(Effect.delay(afterMs), Effect.as(Component.noop))
);

const moment = Effect.gen(function* () {
  const now = yield* Clock.currentTimeMillis;
  const zone = yield* phoneZone;

  return Message.Ticked({ moment: { now, today: dayKey(now, zone), zone } });
});

/** The time each minute. A phone stops its timers behind another app, so it looks again on the way back. */
const clock = returns.pipe(
  Stream.switchMap(() =>
    Stream.fromEffect(moment).pipe(
      Stream.concat(
        moment.pipe(Effect.delay("1 minute"), Stream.fromEffectRepeat)
      )
    )
  )
);

/** How close to the end still counts as there, in points. */
const NEAR = 60;
const isAtEnd = ({ contentHeight, height, y }: Native.ScrollPayload) =>
  y + height >= contentHeight - NEAR;

const words = (language: Language, what: "error" | "offline" | "quota") => ({
  message: t(language, `planning.coach.${what}.message`),
  title: t(language, `planning.coach.${what}.title`),
});

const clear = (person: PersonId) =>
  GloupsUI.ClearThread.make({ input: { person } }).pipe(
    Command.match({
      onFailure: () => Message.NotCleared(),
      onSuccess: () => Component.noop,
    })
  );

const plateFailed = (language: Language, reason: "error" | "quota") =>
  Alert.Alert.make({
    message: t(language, `planning.coach.notePlate.${reason}Message`),
    title: t(language, `planning.coach.notePlate.${reason}Title`),
  }).pipe(Command.asNoop);

const CoachPageNoDeps = Native.component({
  name: "CoachPage",
  props: Schema.Struct(AppRoute.routes.Coach.search),
  model: Model,
  message: Message,
  reads: { app: Ambient, person: SignedIn },
  queries: {
    books: {
      queryMany: GloupsUI.MonthBook,
      args: ({ model, reads }) =>
        booksOf({ months: monthsFor(model), person: reads.person }),
      onChange: () => Message.FoundDays(),
    },
    me: { query: SavedMe, args: ({ reads }) => ({ person: reads.person }) },
    outbox: { query: Waiting, args: () => ({}) },
    thread: {
      query: GloupsUI.Conversation,
      args: ({ reads }) => ({ key: reads.person }),
      onChange: (result) => {
        if (AsyncResult.isSuccess(result)) {
          return Message.Heard();
        }

        return AsyncResult.isFailure(result) && !result.waiting
          ? Message.Lost()
          : undefined;
      },
    },
  },
}).make({
  init: ($) => {
    const { ask = "" } = $.props;
    const page = $.set({
      ...newTalk(ask),
      following: true,
      contentHeight: 0,
      keyboard: null,
      moving: false,
      resizing: false,
    });

    return ask === "" ? page : page.run(Focus.make({}));
  },
  subscriptions: () => [
    Subscription.make("clock", clock),
    Keyboard.onChange((keyboard) =>
      Message.KeyboardMoved({ height: keyboard?.height ?? null })
    ),
  ],
  update: {
    // Asked from elsewhere on the page, it leaves alone what is in the field.
    Asked: ($, { text }) => {
      const asked = asks({ ...$.model, draft: text });

      return asked === null
        ? $.model
        : $.evolve({
            ...asked,
            draft: $.model.draft,
            following: true,
          }).run(NameQuestion.make({ person: $.reads.person }));
    },
    ChoseNew: ($) => {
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
              id: "erase",
              style: "destructive",
              text: t(language, "planning.coach.menu.erase"),
            },
          ],
          message: t(language, "planning.coach.menu.confirmMessage"),
          title: t(language, "planning.coach.menu.confirmTitle"),
        }).pipe(
          Command.map((pressed) =>
            Result.getOrUndefined(pressed) === "erase"
              ? Message.ConfirmedNew()
              : Component.noop
          )
        )
      );
    },
    ConfirmedNew: ($) =>
      $.evolve(clears({ talk: $.model, turns: turnsOf($.queries.thread) })).run(
        clear($.reads.person)
      ),
    Dragged: ($, { toEnd }) => $.evolve({ following: toEnd }),
    Followed: ($) => $.evolve({ moving: false }),
    FoundDays: ($) => {
      const { commands, errands } = errandsOn({
        books: $.queries.books,
        errands: $.model.errands,
        person: $.reads.person,
      });

      return commands.length === 0
        ? $.model
        : $.evolve({ errands: () => errands }).run(...commands);
    },
    GaveUp: ($, { errand }) =>
      $.evolve({
        errands: Arr.filter(({ mealId }) => mealId !== errand.mealId),
      }),
    Grew: ($, { height }) => {
      const grown = $.evolve({ contentHeight: height });

      return $.model.following && !$.model.moving
        ? grown.evolve({ moving: true }).run(MoveToEnd.make({}))
        : grown;
    },
    Heard: ($) => {
      const { language } = $.reads.app;
      const { said, talk, unread } = hears({
        talk: $.model,
        turns: turnsOf($.queries.thread),
      });
      const heard = $.evolve(talk);
      const told =
        said === null
          ? heard
          : heard.run(
              AccessibilityInfo.Announce.make({ announcement: said }).pipe(
                Command.asNoop
              )
            );

      return unread ? told.run(plateFailed(language, "error")) : told;
    },
    KeyboardMoved: ($, { height }) => {
      // The page is also told of a keyboard that is not there, as it opens.
      const moved = $.evolve({
        keyboard: () => height,
        resizing: (resizing) => resizing || height !== $.model.keyboard,
      });

      return $.reads.app.reduceMotion
        ? moved
        : moved.viewTransition([withKeyboard]);
    },
    // A session that ended is the shell's to tell.
    Lost: ($) =>
      isPassing($.queries.thread)
        ? $.run(LookAgain.make({ afterMs: 5000 }))
        : $.model,
    Named: ($, { turn: fresh }) => {
      const { asking } = $.model;

      // Cleared before it left, it stays here.
      if (asking === null || asking.cleared) {
        return $.evolve({ asking: () => null });
      }

      const turn = asking.turn ?? fresh;

      return $.evolve({ asking: () => ({ ...asking, turn }) }).run(
        AskTurn.make({
          language: $.reads.app.language,
          message: asking.text,
          turn,
        }).pipe(
          Command.match({
            onFailure: ({ reason }) => Message.Refused({ reason }),
            onSuccess: () => Message.Taken(),
          })
        )
      );
    },
    NotCleared: ($) => {
      const { talk } = hears({
        talk: { ...$.model, hidden: [] },
        turns: turnsOf($.queries.thread),
      });

      return $.evolve(talk);
    },
    NotNoted: ($, { quota, turn }) =>
      $.evolve({ noting: Arr.filter((one) => one.turn !== turn) }).run(
        plateFailed($.reads.app.language, quota ? "quota" : "error")
      ),
    Noted: ($, { turn }) =>
      $.evolve({
        // Said already, there is no change to wait for.
        noting: $.queries.thread.pipe(
          turnsOf,
          Arr.some(
            ({ id, plate }) => id === turn && Predicate.isString(plate?.mealId)
          )
        )
          ? Arr.filter((one) => one.turn !== turn)
          : Arr.map((one) => (one.turn === turn ? { taken: true, turn } : one)),
      }),
    Drafted: ($, { text }) =>
      $.evolve({ draft: () => text }).run(Focus.make({})),
    PressedClose: ($) => $.run(Router.Back.make({}).pipe(Command.asNoop)),
    PressedMenu: ($) => {
      const { language } = $.reads.app;
      const left = remainingOf({ me: $.queries.me, moment: $.model.moment });
      const isEmpty =
        $.model.asking === null &&
        shownTurns({
          hidden: $.model.hidden,
          turns: turnsOf($.queries.thread),
        }).length === 0;

      return $.run(
        Alert.Alert.make({
          buttons: [
            {
              id: "close",
              style: "cancel",
              text: t(language, "common.close"),
            },
            ...(isEmpty
              ? []
              : [
                  {
                    id: "new",
                    style: "destructive",
                    text: t(language, "planning.coach.menu.newConversation"),
                  } as const,
                ]),
          ],
          message:
            left === null
              ? undefined
              : `${t(language, "planning.coach.composer.remaining", { count: left })}.`,
          title: t(language, "planning.coach.title"),
        }).pipe(
          Command.map((pressed) =>
            Result.getOrUndefined(pressed) === "new"
              ? Message.ChoseNew()
              : Component.noop
          )
        )
      );
    },
    PressedNote: ($, { turn }) => {
      const { model, reads } = $;
      const { moment: current, noting } = model;
      const asked = $.queries.thread.pipe(
        turnsOf,
        Arr.findFirst(({ id }) => id === turn)
      );

      if (
        current === null ||
        Option.isNone(asked) ||
        Arr.some(noting, (one) => one.turn === turn)
      ) {
        return model;
      }

      return $.evolve({ noting: Arr.append({ taken: false, turn }) }).run(
        GloupsUI.NotePlate.make({
          input: {
            day: dayOf(reads.person, current.today),
            eatenAt: current.now,
            language: reads.app.language,
            shown: asked.value.plate?.day ?? null,
            turn,
          },
        }).pipe(
          Command.match({
            onFailure: (error) =>
              Message.NotNoted({
                quota:
                  Predicate.isTagged(error, "Rejected") &&
                  Predicate.isTagged(error.rejection, "QuotaExhausted"),
                turn,
              }),
            onSuccess: () => Message.Noted({ turn }),
          })
        )
      );
    },
    PressedPaywall: ($) =>
      $.run(
        AppRoute.Paywall.push({ search: { reason: "coach" } }).pipe(
          Command.asNoop
        )
      ),
    PressedReload: ($) =>
      $.evolve({ failed: () => null }).run(LookAgain.make({ afterMs: 0 })),
    PressedSend: ($) => {
      const asked = asks($.model);

      return asked === null
        ? $.model
        : $.evolve({ ...asked, following: true }).run(
            NameQuestion.make({ person: $.reads.person })
          );
    },
    PressedUndo: ($, meal) => $.run(NameUndo.make(meal)),
    Refused: ($, { reason }) =>
      $.evolve(
        refused({
          reason,
          talk: $.model,
          turns: turnsOf($.queries.thread),
        })
      ),
    Resized: ($, { height }) => {
      const { contentHeight, following, resizing } = $.model;
      const resized = $.evolve({ resizing: false });

      if (!following) {
        return resized;
      }

      return resized.run(
        resizing
          ? MoveWithKeyboard.make({
              animated: !$.reads.app.reduceMotion,
              end: Math.max(0, contentHeight - height),
            })
          : JumpToEnd.make({})
      );
    },
    Sent: ($, { errand }) => {
      const { commands, errands } = errandsOn({
        books: $.queries.books,
        errands: [...$.model.errands, errand],
        person: $.reads.person,
      });

      return $.evolve({ errands: () => errands }).run(
        ...commands,
        ...(errands.length === 0 ? [] : [GiveUp.make({ errand })])
      );
    },
    Taken: ($) => {
      const { asking } = $.model;

      if (asking === null) {
        return $.model;
      }

      if (asking.cleared) {
        return $.evolve({
          asking: () => null,
          hidden: (hidden) =>
            asking.turn === null ? hidden : Arr.append(hidden, asking.turn),
        }).run(clear($.reads.person));
      }

      const { talk } = hears({
        talk: { ...$.model, asking: { ...asking, sent: true } },
        turns: turnsOf($.queries.thread),
      });

      return $.evolve(talk);
    },
    Ticked: ($, { moment: next }) =>
      $.model.moment === null
        ? // What was heard before the clock was read waited for it.
          $.evolve(
            hears({
              talk: { ...$.model, moment: next },
              turns: turnsOf($.queries.thread),
            }).talk
          )
        : $.evolve({ moment: () => next }),
    Typed: ($, { text }) => $.evolve({ draft: () => text }),
  },
  view: (h, model) => {
    const { app, person } = h.reads;
    const { language, scheme } = app;
    const { color, font, space } = theme(scheme);
    const { asking, draft, errands, failed, keyboard, moment: current } = model;
    const { me, outbox, thread } = h.queries;

    const isKnown = thread.pipe(AsyncResult.value, Option.isSome);
    const isLost = AsyncResult.isFailure(thread);
    const shown = Arr.filter(
      shownTurns({ hidden: model.hidden, turns: turnsOf(thread) }),
      (turn) => !isUnanswered(turn)
    );
    // The question on its way, until the conversation has it.
    const echo: ThreadTurn[] =
      asking === null ||
      asking.cleared ||
      Arr.some(shown, ({ id }) => id === asking.turn)
        ? []
        : [
            {
              askedAt: asking.at,
              code: null,
              id: asking.turn ?? TurnId.make("asking"),
              meals: [],
              plate: null,
              question: asking.text,
              status: "open",
              text: "",
            },
          ];
    const turns = [...shown, ...echo];
    const answering = Option.filter(
      Arr.last(turns),
      ({ status }) => status === "open"
    );
    const stamps =
      current === null ? [] : stampsOf({ ...app, ...current, turns });
    const removed = [
      ...Arr.flatMap(errands, ({ _tag, mealId }) =>
        _tag === "Undo" ? [mealId] : []
      ),
      ...Arr.flatMap(entriesOf(outbox), ({ draft: { write } }) =>
        Predicate.isTagged(write, "RemoveMeal") ? [write.mealId] : []
      ),
    ];

    const lost =
      isLost &&
      Notice(h, {
        action: t(language, "planning.coach.reload"),
        onPress: Message.PressedReload(),
        ...words(language, isPassing(thread) ? "offline" : "error"),
      });
    const refusal =
      failed !== null &&
      (failed.reason === "quota"
        ? Notice(h, {
            action: t(language, "planning.coach.quota.unlimited"),
            onPress: Message.PressedPaywall(),
            ...words(language, "quota"),
          })
        : Notice(h, {
            action: t(language, "planning.coach.reload"),
            onPress: Message.PressedReload(),
            ...words(language, "error"),
          }));

    return h.view
      .style({ backgroundColor: color.background, flex: 1 })
      .children(
        Header(h, {
          onClose: Message.PressedClose(),
          onMore: Message.PressedMenu(),
        }),
        h.view
          .style({ marginBottom: space.xs, marginHorizontal: space.screen })
          .children(
            current !== null &&
              Compass(h, {
                fallback: () => h.view,
                onEmit: { Asked: ({ text }) => Message.Asked({ text }) },
                props: {
                  lever: leverOf(thread),
                  now: current.now,
                  person,
                  today: current.today,
                },
              })
          ),
        Scroll(h, { sheet: true })
          .ref(Conversation)
          .prop("keyboardDismissMode", "on-drag")
          .contentContainerStyle({
            gap: 8,
            paddingBottom: space.lg,
            paddingTop: space.sm,
          })
          .on("contentSizeChange", ({ height }) =>
            turns.length === 0 ? undefined : Message.Grew({ height })
          )
          // iOS would stop at the end there is before the keyboard is up.
          .prop("scrollToOverflowEnabled", true)
          .on("layout", ({ layout: { height } }) =>
            turns.length === 0 ? undefined : Message.Resized({ height })
          )
          .on("scrollBeginDrag", Message.Dragged({ toEnd: false }))
          .on("scrollEndDrag", (at) => Message.Dragged({ toEnd: isAtEnd(at) }))
          // It also ends the page's own moves, which say nothing of the person.
          .on("momentumScrollEnd", (at) =>
            !model.following && isAtEnd(at)
              ? Message.Dragged({ toEnd: true })
              : undefined
          )
          .children(
            isKnown &&
              turns.length === 0 &&
              Text(h, "label", "inkSecondary")
                .key("empty")
                .style({
                  ...font.body,
                  marginTop: space.lg,
                  textAlign: "center",
                })
                .children(t(language, "planning.coach.empty")),
            Arr.map(turns, (turn, index) =>
              Turn(h, {
                fallback: () => Unavailable(h),
                key: turn.id,
                onEmit: {
                  Noted: () => Message.PressedNote({ turn: turn.id }),
                  Opened: ({ mealId }) =>
                    Message.Sent({
                      errand: {
                        _tag: "Open",
                        askedAt: turn.askedAt,
                        mealId,
                      },
                    }),
                  Undone: ({ mealId }) =>
                    Message.PressedUndo({ askedAt: turn.askedAt, mealId }),
                },
                props: {
                  noting: Arr.some(model.noting, (one) => one.turn === turn.id),
                  removed: Arr.filter(removed, (mealId) =>
                    Arr.some(turn.meals, ({ id }) => id === mealId)
                  ),
                  stamp: stamps[index] ?? null,
                  turn,
                },
              })
            ),
            Option.isSome(answering) &&
              Answer(h, {
                fallback: () => Unavailable(h),
                key: "answer",
                props: {
                  turn:
                    echo.length > 0 && asking?.sent !== true
                      ? null
                      : answering.value.id,
                },
              }),
            lost === false ? refusal : lost
          ),
        Composer(h, {
          above:
            current !== null &&
            isKnown &&
            !isLost &&
            failed === null &&
            !isBusy(model) &&
            Suggestions(h, {
              fallback: () => h.view,
              onEmit: {
                Picked: ({ suggestion: { draft: start, label } }) =>
                  start === undefined
                    ? Message.Asked({ text: label })
                    : Message.Drafted({ text: start }),
              },
              props: {
                asked: Arr.map(turns, ({ question }) => question),
                now: current.now,
                person,
                today: current.today,
                zone: current.zone,
              },
            }),
          blocked: !canAsk(model),
          draft,
          keyboard,
          maxLength: MAX_LENGTH,
          onSend: Message.PressedSend(),
          onType: (text) => Message.Typed({ text }),
          remaining: remainingOf({ me, moment: current }),
        })
      );
  },
});

/** The coach: the conversation, the challenge of the week over it, and the field to write in. */
export const CoachPage = CoachPageNoDeps.pipe(Component.provide(AskTurnLive));
