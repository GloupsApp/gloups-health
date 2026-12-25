import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";
import { KeyboardAvoidingView } from "@effect/ui-native/kit/KeyboardAvoidingView";
import * as Native from "@effect/ui-native/Native";
import { shownBody } from "@gloups/client/overlay";
import {
  SavedBody,
  SavedDay,
  SavedHabits,
  SavedMe,
} from "@gloups/client/saved";
import { entriesOf, Waiting } from "@gloups/client/waiting";
import { dateOf, dayOf } from "@gloups/domain/Day/Day.id";
import { type Aim, photosOf } from "@gloups/domain/Day/Reading";
import { MealTip } from "@gloups/domain/Library/tips";
import type { PersonId } from "@gloups/domain/Person.id";
import { dayKey, IsoDate } from "@gloups/domain/rules/calendar";
import { daySummary } from "@gloups/domain/rules/day";
import type { Language } from "@gloups/domain/rules/language";
import { totalsOf } from "@gloups/domain/rules/meal";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { formatCalories, formatKcal } from "#format/format";
import { t } from "#i18n/index";
import { BottomBar } from "#kit/BottomBar";
import { Button } from "#kit/Button";
import { keyboardOffset } from "#kit/keyboard";
import { Scroll } from "#kit/Scroll";
import { Sheet } from "#kit/Sheet";
import { Heading, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { Toasts, ToastsMessage } from "#kit/Toasts";
import * as Meals from "#meals/commands";
import { Analysing } from "#meals/components/Analysing";
import { Composer } from "#meals/components/Composer";
import { MealEditor } from "#meals/components/MealEditor";
import { Spoken } from "#meals/components/Spoken";
import { TroublePanel } from "#meals/components/TroublePanel";
import { seek } from "#meals/find";
import { Told } from "#meals/log-known";
import type { Trouble } from "#meals/plate";
import { quotaLabel } from "#meals/quota";
import { analysesOf, answers, mealsOf, sheetOf } from "#meals/saved";
import { SentSentence } from "#meals/SentSentence";
import { SignedIn } from "#session/components/SignedIn";
import { PhoneTime, ticking } from "#sync/clock";

import { AppRoute } from "../routes.ts";

const Message = UiSchema.TaggedEnum({
  Ticked: { at: PhoneTime },
  /** The day or the outbox changed. */
  Looked: {},
  Described: { text: Schema.String },
  Asked: { date: IsoDate, mealId: Schema.String },
  FailedAsk: {},
  ReadTips: { tips: Schema.Array(MealTip) },
  TookTip: { itemId: Schema.String },
  Moving: { date: IsoDate },
  PressedCorrect: {},
  ClosedCorrection: {},
  RanOut: {},
  PressedPhoto: {},
  LoggedUsual: { told: Told },
  /** The ways on from a question that ended with nothing. */
  PressedRetry: {},
  PressedRestart: {},
  PressedRetake: {},
  PressedManual: { text: Schema.String },
  PressedPlans: {},
  PressedClose: {},
  PressedDiscard: {},
  Settled: {},
});
type Message = typeof Message.Type;

/** The answer can be there before the page knows what it asked. */
const LookNow = Command.make("LogPage.lookNow", {}, () =>
  Effect.succeed(Message.Looked())
);

const back = Router.Back.make({}).pipe(Command.asNoop);

/** What was written, for a question asked in words. */
const wordsOf = (aim: Aim): string => {
  if (!Predicate.isTagged(aim, "NewMeal")) {
    return aim.text;
  }

  return Predicate.isTagged(aim.evidence, "Words") ? aim.evidence.text : "";
};

type Seeking = Parameters<typeof seek>[0];

interface Asked {
  readonly model: {
    readonly at: PhoneTime | null;
    readonly mealId: string | null;
  };
  readonly queries: Pick<Seeking, "days" | "outbox"> & {
    readonly me: Parameters<typeof answers>[0];
  };
}

/** What there is of the meal this sheet is about, null before there is one. */
const soughtIn = ({
  model: { at, mealId },
  queries: { days, me, outbox },
}: Asked) =>
  mealId === null
    ? null
    : seek({ days, mealId, now: at?.now ?? 0, online: answers(me), outbox });

/** What the question ended with, once it ended with nothing. */
const troubleIn = (asked: Asked) => {
  const sought = soughtIn(asked);

  return sought !== null && Predicate.isTagged(sought.plate, "Trouble")
    ? { ...sought.plate, day: sought.day }
    : null;
};

/**
 * Lets go of the reading that failed, when the person goes another way. What
 * still waits is not given up.
 */
const lettingGo = (asked: Asked) => {
  const trouble = troubleIn(asked);

  return trouble === null || trouble.day === null || trouble.readingId === null
    ? []
    : [
        Meals.LetGo.make({
          commandId: null,
          day: trouble.day,
          readingId: trouble.readingId,
        }).pipe(Command.asNoop),
      ];
};

/** Whether it may work later: its reading is kept in the journal until then. */
const waitsForAi = (kind: Trouble | undefined): boolean =>
  kind === "usedUp" || kind === "unavailable";

/** What was sent from the camera: only the sheet that opens for it asks. */
const sentTo = ({
  model,
  reads,
}: {
  readonly model: { readonly at: PhoneTime | null };
  readonly reads: { readonly sent: string | null };
}) => (model.at === null ? reads.sent : null);

/** Asks the model about a sentence. */
const asking = (
  {
    props: { date },
    reads: {
      app: { language },
      person,
    },
  }: {
    readonly props: { readonly date?: string | undefined };
    readonly reads: {
      readonly app: { readonly language: Language };
      readonly person: PersonId;
    };
  },
  text: string
) =>
  Meals.AskMeal.make({
    date,
    evidence: { _tag: "Words", text },
    language,
    person,
  }).pipe(
    Command.match({
      onFailure: () => Message.FailedAsk(),
      onSuccess: Message.Asked,
    })
  );

/** What is read, and the way out that does not stop it. */
const Watching = (
  h: Look<Message>,
  reading: Parameters<typeof Analysing>[1]
) => {
  const { language } = h.reads.app;

  return h.view
    .key("watching")
    .style({ flex: 1 })
    .children(
      Scroll(h, { sheet: true })
        .contentContainerStyle({ paddingBottom: 24, paddingHorizontal: 0 })
        .children(Analysing(h, reading)),
      // Leaving does not stop the analysis, and nothing else says so.
      BottomBar(h).children(
        Button(h, {
          id: "background",
          label: t(language, "logging.log.background"),
          onPress: Message.PressedClose(),
          variant: "secondary",
        }).prop(
          "accessibilityLabel",
          t(language, "logging.log.backgroundLabel")
        )
      )
    );
};

/** A question that ended with nothing, and the ways on. */
const Troubled = (
  h: Look<Message>,
  {
    kind,
    now,
    retries,
  }: {
    readonly kind: Trouble;
    readonly now: number;
    readonly retries: boolean;
  }
) =>
  h.view
    .key(`troubled:${kind}`)
    .style({ flex: 1 })
    .children(
      Spoken(h, {
        props: {
          words: t(h.reads.app.language, `logging.log.trouble.${kind}.title`),
        },
      }),
      Scroll(h, { sheet: true })
        .contentContainerStyle({
          flexGrow: 1,
          justifyContent: "center",
          paddingBottom: 24,
          paddingHorizontal: 0,
        })
        .children(
          TroublePanel(h, {
            kind,
            now,
            ways: {
              onClose: Message.PressedClose(),
              onDescribe: Message.PressedRestart(),
              onDiscard: Message.PressedDiscard(),
              onManual: Message.PressedManual({ text: "" }),
              onPlans: Message.PressedPlans(),
              onRetake: Message.PressedRetake(),
              onRetry: retries ? Message.PressedRetry() : null,
            },
          })
        )
    );

/** Nothing is known of it yet. */
const Looking = (h: Look<Message>) =>
  h.view
    .key("looking")
    .style({ alignItems: "center", flex: 1, justifyContent: "center" })
    .children(
      ActivityIndicator(h, {
        props: { color: theme(h.reads.app.scheme).color.accent },
      })
    );

/** A meal another phone took off the day. */
const Gone = (h: Look<Message>) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);

  return h.view
    .key("gone")
    .style({ flex: 1, gap: 14, padding: space.screen })
    .children(
      Heading(h, "heading").children(t(language, "logging.meal.gone")),
      Button(h, {
        id: "journal",
        label: t(language, "logging.meal.backToJournal"),
        onPress: Message.PressedClose(),
        variant: "secondary",
      })
    );
};

/** Under a meal just read: the analyses nearly spent, and what the day has left. */
const Notes = (
  h: Look<Message>,
  {
    left,
    quota,
  }: { readonly quota: string | null; readonly left: number | null }
) => {
  const { language } = h.reads.app;
  const note = (words: string) =>
    Text(h, "caption", "inkSecondary")
      .key(words)
      .style({ textAlign: "center" })
      .children(words);

  return [
    quota !== null && note(quota),
    left !== null &&
      note(
        t(language, left < 0 ? "logging.log.over" : "logging.log.left", {
          kcal: formatKcal(Math.abs(left), language),
        })
      ),
  ];
};

/**
 * Where an analysis is watched, wherever it was asked for: the sentence, then
 * the foods as they are read, then the meal, which is in the journal already.
 * Leaving does not stop it, and coming back shows the same one.
 */
const Page = Native.component({
  name: "LogPage",
  props: Schema.Struct(AppRoute.routes.Log.search),
  model: Schema.Struct({
    at: Schema.NullOr(PhoneTime),
    /** What was written, kept for whoever starts over. */
    written: Schema.String,
    sending: Schema.Boolean,
    /** Whether the phone could not store the question. */
    failed: Schema.Boolean,
    mealId: Schema.NullOr(Schema.String),
    /** Asked on this sheet, by someone who still looks at it. */
    asked: Schema.Boolean,
    /** The days it may be on: two while it moves. */
    dates: Schema.Array(IsoDate),
    correcting: Schema.Boolean,
    /** No analysis was left. The question itself is given up. */
    ranOut: Schema.Boolean,
    /** Null until they are asked for. */
    tips: Schema.Array(MealTip).pipe(Schema.NullOr),
  }),
  message: Message,
  reads: { app: Ambient, person: SignedIn, sent: SentSentence },
  queries: {
    body: { query: SavedBody, args: ({ reads }) => ({ person: reads.person }) },
    days: {
      queryMany: SavedDay,
      args: ({ model, reads }) =>
        Arr.map(model.dates, (date) => ({ day: dayOf(reads.person, date) })),
      onChange: () => Message.Looked(),
    },
    habits: {
      query: SavedHabits,
      args: ({ reads }) => ({ person: reads.person }),
    },
    me: { query: SavedMe, args: ({ reads }) => ({ person: reads.person }) },
    outbox: {
      query: Waiting,
      args: () => ({}),
      onChange: () => Message.Looked(),
    },
  },
}).make({
  init: ($) => {
    const { meal, q = "" } = $.props;

    return {
      asked: false,
      at: null,
      correcting: false,
      dates: [],
      failed: false,
      mealId: meal ?? null,
      ranOut: false,
      sending: false,
      tips: null,
      written: q,
    };
  },
  subscriptions: () => [ticking((at) => Message.Ticked({ at }))],
  update: {
    // The day it went to, which is not the one the sheet was opened on when
    // midnight has passed since.
    Asked: ($, { date, mealId }) =>
      $.evolve({
        asked: true,
        dates: () => [date],
        mealId: () => mealId,
        ranOut: false,
        sending: false,
        tips: () => null,
      }).run(LookNow.make({})),
    ClosedCorrection: ($) => $.evolve({ correcting: false }),
    Described: ($, { text }) =>
      $.model.sending
        ? $.model
        : $.evolve({
            failed: false,
            sending: true,
            written: text,
          }).run(asking($, text)),
    FailedAsk: ($) => $.evolve({ failed: true, sending: false }),
    LoggedUsual: ($, { told }) =>
      $.send(Toasts, ToastsMessage.Shown({ toast: told })).run(back),
    Looked: ($) => {
      const sought = soughtIn($);

      if (sought === null || sought.day === null) {
        return $.model;
      }

      const trouble = troubleIn($);
      const { reread } = sought;
      const heldBack =
        trouble?.kind === "tomorrow"
          ? trouble
          : reread?.state === "quota"
            ? reread
            : null;

      // It is told here and now: a question that comes back tomorrow would
      // log the meal twice, beside the one written by hand. One asked before
      // was promised to be sent, and stays.
      if ($.model.asked && !$.model.ranOut && heldBack !== null) {
        return $.evolve({ ranOut: true }).run(
          Meals.LetGo.make({
            commandId: heldBack.commandId,
            day: sought.day,
            readingId: null,
          }).pipe(Command.asNoop)
        );
      }

      return $.model.mealId !== null &&
        $.model.tips === null &&
        Predicate.isTagged(sought.plate, "Meal")
        ? $.evolve({ tips: () => [] }).run(
            Meals.ReadTips.make({
              day: sought.day,
              language: $.reads.app.language,
              mealId: $.model.mealId,
            }).pipe(Command.map((tips) => Message.ReadTips({ tips })))
          )
        : $.model;
    },
    Moving: ($, { date }) =>
      $.evolve({ dates: (dates) => Arr.dedupe([date, ...dates]) }),
    PressedClose: ($) =>
      waitsForAi(troubleIn($)?.kind)
        ? $.run(back)
        : $.run(...lettingGo($), back),
    PressedCorrect: ($) => $.evolve({ correcting: true }),
    PressedDiscard: ($) => $.run(...lettingGo($), back),
    PressedManual: ($, { text: typed }) => {
      const { at, mealId, ranOut, written } = $.model;

      // From the sentence it goes over this sheet; from a dead end, in its place.
      if (mealId === null) {
        return $.run(
          AppRoute.Manual.push({
            search: { date: $.props.date, ...(typed !== "" && { q: typed }) },
          }).pipe(Command.asNoop)
        );
      }

      // One with no analysis left for it was given up as it was told.
      const trouble = ranOut ? null : troubleIn($);
      const text = trouble === null ? written : wordsOf(trouble.aim);
      const day = trouble?.day ?? null;

      return $.run(
        AppRoute.Manual.replace({
          search: {
            date:
              day === null || dateOf(day) === at?.date
                ? $.props.date
                : dateOf(day),
            // What was not read stays in the journal until this one is saved.
            ...(trouble !== null && { meal: mealId }),
            ...(text !== "" && { q: text }),
          },
        }).pipe(Command.asNoop)
      );
    },
    PressedPhoto: ($) => {
      const sought = soughtIn($);

      return sought !== null && Predicate.isTagged(sought.plate, "Meal")
        ? $.run(
            AppRoute.Photo.push({
              params: { id: sought.plate.meal.id },
              search: { photos: sought.plate.meal.photos },
            }).pipe(Command.asNoop)
          )
        : $.model;
    },
    PressedPlans: ($) =>
      $.run(
        AppRoute.Paywall.replace({ search: { reason: "quota" } }).pipe(
          Command.asNoop
        )
      ),
    PressedRestart: ($) =>
      $.evolve({ failed: false, mealId: () => null, ranOut: false }).run(
        ...lettingGo($)
      ),
    PressedRetake: ($) =>
      $.run(
        ...lettingGo($),
        AppRoute.Camera.replace({ search: { date: $.props.date } }).pipe(
          Command.asNoop
        )
      ),
    PressedRetry: ($) => {
      const trouble = troubleIn($);
      const { mealId } = $.model;

      if (trouble === null || trouble.day === null || mealId === null) {
        return $.model;
      }

      if (trouble.commandId !== null) {
        return $.run(Meals.SendNow.make({}).pipe(Command.asNoop));
      }

      const { aim, day, eatenAt } = trouble;

      return $.run(
        Meals.AskAgain.make({
          aim,
          day,
          eatenAt,
          language: $.reads.app.language,
          mealId,
        }).pipe(
          Command.match({
            onFailure: () => Message.FailedAsk(),
            onSuccess: () => Message.Settled(),
          })
        )
      );
    },
    RanOut: ($) => $.evolve({ ranOut: true }),
    ReadTips: ($, { tips }) => $.evolve({ tips: () => tips }),
    Settled: ($) => $.model,
    Ticked: ($, { at }) => {
      const { dates } = $.model;
      const ticked = $.evolve({
        at: () => at,
        dates: () =>
          Arr.isReadonlyArrayEmpty(dates)
            ? [$.props.date ?? dayKey(at.now, at.zone)]
            : dates,
      });
      const sent = sentTo($);

      return sent === null
        ? ticked
        : ticked
            .evolve({ sending: true, written: () => sent })
            .run(SentSentence.set(null), asking($, sent));
    },
    TookTip: ($, { itemId }) =>
      $.evolve({
        tips: (tips) =>
          Arr.filter(tips ?? [], ({ action }) => action.itemId !== itemId),
      }),
  },
  view: (h, model) => {
    const { app, person } = h.reads;
    const { language, scheme } = app;
    const { space } = theme(scheme);
    const { date } = h.props;
    const { at, correcting, mealId, ranOut, sending, tips, written } = model;
    const analyses = analysesOf({ at, me: h.queries.me });
    const quota = analyses === null ? null : quotaLabel(analyses, language);
    const sought = soughtIn({ model, queries: h.queries });
    const sent = sentTo({ model, reads: h.reads });
    const isSending = sending || sent !== null;

    const body = () => {
      if (ranOut) {
        return Troubled(h, {
          kind: "quota",
          now: at?.now ?? 0,
          retries: false,
        });
      }

      if (isSending) {
        return Watching(h, {
          foods: [],
          mealId: "",
          photo: null,
          says: sent ?? written,
        });
      }

      if (sought === null || mealId === null) {
        return Composer(h, {
          key: "composer",
          onEmit: {
            ByHand: ({ text }) => Message.PressedManual({ text }),
            Described: ({ text }) => Message.Described({ text }),
            Logged: ({ told }) => Message.LoggedUsual({ told }),
          },
          props: {
            failed: model.failed,
            initial: written,
            past: date !== undefined,
            quota: quota ?? "",
          },
        });
      }

      const { absence, day, plate, reread, state } = sought;

      if (Predicate.isTagged(plate, "Trouble")) {
        return Troubled(h, {
          kind: plate.kind,
          now: at?.now ?? 0,
          retries: !plate.isPhotoLost,
        });
      }

      if (Predicate.isTagged(plate, "Reading")) {
        return Watching(h, {
          foods: plate.foods,
          mealId,
          photo: Option.getOrNull(Arr.head(photosOf(plate.aim))),
          says: wordsOf(plate.aim),
        });
      }

      if (!Predicate.isTagged(plate, "Meal") || day === null || at === null) {
        // Asked here, it shows in a moment. Asked elsewhere, it is looked for.
        if (h.props.meal === undefined) {
          return Watching(h, { foods: [], mealId, photo: null, says: written });
        }

        return absence === "looking" ? Looking(h) : Gone(h);
      }

      if (reread?.kind === "whole" && reread.state === "going") {
        return Watching(h, {
          foods: [],
          mealId,
          photo: null,
          says: reread.says,
        });
      }

      const { meal } = plate;
      // One about a food taken off the plate, or answered away like the oil,
      // has nothing left to act on. Of the rest, one is shown.
      const tip = Arr.findFirst(tips ?? [], ({ action }) =>
        Arr.some(
          meal.items,
          ({ hidden, id }) => id === action.itemId && !hidden
        )
      );
      const isToday = dateOf(day) === dayKey(at.now, at.zone);
      const theirs = shownBody({
        entries: entriesOf(h.queries.outbox),
        person,
        sheet: sheetOf(h.queries.body),
      });
      // Without a profile, the goal would not be theirs.
      const left =
        isToday && theirs.profile !== null
          ? daySummary({
              body: theirs,
              date: dateOf(day),
              day: state,
              now: at.now,
            }).remainingKcal
          : null;
      const isNearlySpent =
        analyses !== null &&
        analyses.remaining !== null &&
        analyses.remaining <= 1;

      return h.view
        .key("done")
        .style({ flex: 1 })
        .children(
          Spoken(h, {
            props: {
              words: t(language, "logging.log.done", {
                calories: formatCalories(totalsOf(meal).totalKcal, language),
              }),
            },
          }),
          MealEditor(h, {
            key: meal.id,
            onEmit: {
              ClosedCorrection: () => Message.ClosedCorrection(),
              Moving: (moving) => Message.Moving({ date: dateOf(moving.day) }),
              PressedCorrect: () => Message.PressedCorrect(),
              PressedPhoto: () => Message.PressedPhoto(),
              PressedPin: () => Message.Settled(),
              RanOut: () => Message.RanOut(),
              TookTip: ({ itemId }) => Message.TookTip({ itemId }),
            },
            props: {
              at,
              correcting,
              day,
              failed: false,
              foot: true,
              journal: false,
              meal,
              pinned: null,
              recent: [...state.meals, ...mealsOf(h.queries.habits)],
              reread,
              tip: Option.getOrNull(tip),
            },
            slots: {
              // The meal is in the journal before this draws, so there is nothing
              // to confirm: one button to leave.
              foot: h.view.style({ gap: space.sm }).children(
                Notes(h, { left, quota: isNearlySpent ? quota : null }),
                Button(h, {
                  haptic: true,
                  icon: "check",
                  id: "done",
                  label: t(language, "common.done"),
                  onPress: Message.PressedClose(),
                })
              ),
            },
          })
        );
    };

    const isComposing = sought === null && !isSending;

    return KeyboardAvoidingView(h, {
      props: { offset: keyboardOffset(h.reads.app) },
      view: ({ root }) =>
        root(
          Sheet(h, {
            children: h.view.style({ flex: 1 }).children(body()),
            onClose: Message.PressedClose(),
            title: isComposing ? t(language, "logging.log.title") : undefined,
          })
        ),
    });
  },
});

export const LogPage = Page.pipe(Component.provide(Meals.layer));
