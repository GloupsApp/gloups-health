import * as BackHandler from "@effect/ui-native/kit/BackHandler";
import * as Native from "@effect/ui-native/Native";
import { DayId, dayOf } from "@gloups/domain/Day/Day.id";
import { DayLine, DayMeal } from "@gloups/domain/Day/Meal";
import { MealTip } from "@gloups/domain/Library/tips";
import { personOf } from "@gloups/domain/owned";
import { dayKey, Instant } from "@gloups/domain/rules/calendar";
import type { Language } from "@gloups/domain/rules/language";
import { MealType } from "@gloups/domain/rules/meal";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { formatFreeAgain } from "#format/format";
import { t } from "#i18n/index";
import { BottomBar } from "#kit/BottomBar";
import { makeRoom } from "#kit/motion";
import { Scroll } from "#kit/Scroll";
import { sheetTop } from "#kit/Sheet";
import { Text } from "#kit/Text";
import { theme } from "#kit/theme";
import { UndoRow } from "#kit/UndoRow";
import { PhoneTime } from "#sync/clock";

import { ChangeMeal, LetGo } from "../commands.ts";
import { MealEdit } from "../edits.ts";
import { Reread } from "../plate.ts";
import { AddFood } from "./AddFood.ts";
import { CorrectionSheet } from "./CorrectionSheet.ts";
import { MealPlate } from "./MealPlate.ts";

const Message = UiSchema.TaggedEnum({
  Edited: { edit: MealEdit },
  Kept: {},
  Failed: {},
  /** What was asked of the model ended with nothing. */
  Ended: { reread: Reread },
  PressedAdd: {},
  ClosedAdd: {},
  UndidRemove: {},
  ForgotRemoved: {},
  PressedCorrect: {},
  Corrected: { text: Schema.String },
  CancelledCorrection: {},
  PressedPhoto: {},
  PressedPin: { itemId: Schema.String },
});

const MealEditorEvents = UiSchema.TaggedEnum({
  /** The meal is going to another day. */
  Moving: { day: DayId },
  /** The proposal on this food was taken: it no longer holds. */
  TookTip: { itemId: Schema.String },
  /** No analysis is left for what was asked. */
  RanOut: {},
  PressedCorrect: {},
  /** The sentence was sent, or given up. */
  ClosedCorrection: {},
  PressedPhoto: {},
  PressedPin: { itemId: Schema.String },
});

/** The write of a change, on the meal as it is on the screen. */
const change = (
  {
    props: { day, meal, recent },
    reads: {
      app: { language },
    },
  }: {
    readonly props: Pick<
      Parameters<typeof ChangeMeal.make>[0],
      "day" | "meal" | "recent"
    >;
    readonly reads: { readonly app: { readonly language: Language } };
  },
  edit: MealEdit
) =>
  ChangeMeal.make({ day, edit, language, meal, recent }).pipe(
    Command.match({
      onFailure: () => Message.Failed(),
      onSuccess: () => Message.Kept(),
    })
  );

const letGo = (day: DayId, { commandId, readingId }: Reread) =>
  LetGo.make({ commandId, day, readingId }).pipe(Command.asNoop);

/** Why the last change was not kept, and how it is said. */
const TROUBLES = {
  changedMeanwhile: "logging.meal.changedMeanwhile",
  saveFailed: "logging.meal.saveFailed",
  usedUp: "common.usedUp",
} as const;

const troubleOf = ({ state }: Reread) => {
  if (state === "usedUp") {
    return "usedUp";
  }

  return state === "changed" ? "changedMeanwhile" : "saveFailed";
};

/** The sentence that corrected the whole: one about a food has its own field. */
const unsentOf = ({ kind, says }: Reread): string =>
  kind === "whole" ? says : "";

const ended = (reread: Reread | null) =>
  reread === null || reread.state === "going"
    ? undefined
    : Message.Ended({ reread });

/**
 * A meal that can be put right, the same after an analysis and in the journal.
 * It scrolls under what the page puts in `above`, over a bar that holds the way
 * back of the last removal and what the page puts in `foot`.
 */
export const MealEditor = Native.component({
  name: "MealEditor",
  props: Schema.Struct({
    at: PhoneTime,
    /** The day that holds the meal. */
    day: DayId,
    meal: DayMeal,
    /** What the model is asked of it, or could not answer. */
    reread: Schema.NullOr(Reread),
    /** The person's latest meals, which tell the hours they keep. */
    recent: Schema.Array(
      Schema.Struct({ eatenAt: Instant, mealType: MealType })
    ),
    /** Whether the sentence that corrects the whole is being written. */
    correcting: Schema.Boolean,
    /** In the journal, the page shows the photo and holds the correction. */
    journal: Schema.Boolean,
    /** The foods kept as favourites. Null offers no star. */
    pinned: Schema.Array(Schema.String).pipe(Schema.NullOr),
    tip: Schema.NullOr(MealTip),
    /** Whether `foot` holds anything. */
    foot: Schema.Boolean,
    /** Whether something else the page did to the meal was not kept. */
    failed: Schema.Boolean,
  }),
  model: Schema.Struct({
    adding: Schema.Boolean,
    /** The food just taken off, while it can come back. */
    removed: Schema.NullOr(DayLine),
    /** A correction that was not made, to send again without typing it. */
    unsent: Schema.String,
    /** What went wrong last, null when nothing did. */
    failed: Schema.NullOr(
      Schema.Literals(["saveFailed", "changedMeanwhile", "usedUp"])
    ),
  }),
  message: Message,
  events: MealEditorEvents,
  slots: ["above", "foot"],
  reads: { app: Ambient },
}).make({
  init: ($) => {
    const first = $.set({
      adding: false,
      failed: null,
      removed: null,
      unsent: "",
    });
    const { day, reread } = $.props;

    // It ended while nobody looked.
    return reread === null || reread.state === "going"
      ? first
      : $.set({
          adding: false,
          failed: troubleOf(reread),
          removed: null,
          unsent: unsentOf(reread),
        }).run(letGo(day, reread));
  },
  // Android's Back would close the whole meal over the sentence.
  subscriptions: ({ props }) => [
    props.correcting && BackHandler.onPress(Message.CancelledCorrection()),
  ],
  onPropsChange: ({ reread }, before) =>
    reread?.state === before.reread?.state ? undefined : ended(reread),
  update: {
    CancelledCorrection: ($) => $.emit(MealEditorEvents.ClosedCorrection()),
    ClosedAdd: ($) => $.evolve({ adding: false }),
    Corrected: ($, { text }) =>
      $.evolve({ unsent: () => "" })
        .run(change($, MealEdit.Corrected({ text })))
        .emit(MealEditorEvents.ClosedCorrection()),
    Edited: ($, { edit }) => {
      const removed = MealEdit.isAnyOf(["Removed"])(edit)
        ? Option.getOrNull(
            Arr.findFirst($.props.meal.items, ({ id }) => id === edit.itemId)
          )
        : $.model.removed;

      const edited = $.evolve({
        adding: false,
        failed: null,
        removed: () => removed,
      })
        .viewTransition(makeRoom($.reads.app))
        .run(change($, edit));

      if (MealEdit.isAnyOf(["TookTip"])(edit)) {
        return edited.emit(
          MealEditorEvents.TookTip({ itemId: edit.action.itemId })
        );
      }

      const to = MealEdit.isAnyOf(["Eaten"])(edit)
        ? dayOf(personOf($.props.day), dayKey(edit.at, $.props.at.zone))
        : $.props.day;

      // Said before it is written: the page has to look for it there by then.
      return to === $.props.day
        ? edited
        : edited.emit(MealEditorEvents.Moving({ day: to }));
    },
    Ended: ($, { reread }) => {
      const told = $.evolve({
        failed: troubleOf(reread),
        unsent: () => unsentOf(reread),
      }).run(letGo($.props.day, reread));

      return reread.state === "quota"
        ? told.emit(MealEditorEvents.RanOut())
        : told;
    },
    Failed: ($) => $.evolve({ failed: "saveFailed" }),
    Kept: ($) => $.model,
    ForgotRemoved: ($) => $.evolve({ removed: () => null }),
    PressedAdd: ($) => $.evolve({ adding: true }),
    PressedCorrect: ($) => $.emit(MealEditorEvents.PressedCorrect()),
    PressedPhoto: ($) => $.emit(MealEditorEvents.PressedPhoto()),
    PressedPin: ($, { itemId }) =>
      $.emit(MealEditorEvents.PressedPin({ itemId })),
    UndidRemove: ($) => {
      const { removed } = $.model;
      const isBack = Arr.some(
        $.props.meal.items,
        ({ id }) => id === removed?.id
      );

      // A removal that was refused left the food where it was.
      return removed === null || isBack
        ? $.evolve({ removed: () => null })
        : $.evolve({ removed: () => null }).run(
            change(
              $,
              MealEdit.Added({
                food: Struct.pick(removed, ["hidden", "name", "portion"]),
              })
            )
          );
    },
  },
  view: (h, { adding, failed, removed, unsent }) => {
    const { app } = h.reads;
    const { language, scheme } = app;
    const { color, radius, space } = theme(scheme);
    const { at, correcting, foot, journal, meal, pinned, reread, tip } =
      h.props;

    if (correcting) {
      return h.view
        .style({
          backgroundColor: color.background,
          flex: 1,
          // The log sheet has a header, the meal page only its picture.
          paddingTop: journal ? sheetTop(app) : 0,
        })
        .children(
          CorrectionSheet(h, {
            onEmit: {
              Cancelled: () => Message.CancelledCorrection(),
              Corrected: ({ text }) => Message.Corrected({ text }),
            },
            props: { initial: unsent },
          })
        );
    }

    const trouble = h.view
      .style({
        backgroundColor: color.card,
        borderRadius: radius.tile,
        marginBottom: space.sm,
        marginHorizontal: space.screen,
        padding: 14,
      })
      .children(
        Text(h, "caption", "inkOnSurface")
          .prop("role", "alert")
          .children(
            t(language, TROUBLES[failed ?? "saveFailed"], {
              time: formatFreeAgain(at.now, app),
            })
          )
      );

    const plate = MealPlate(h, {
      key: meal.id,
      onEmit: {
        Edited: ({ edit }) => Message.Edited({ edit }),
        PressedAdd: () => Message.PressedAdd(),
        PressedCorrect: () => Message.PressedCorrect(),
        PressedPhoto: () => Message.PressedPhoto(),
        PressedPin: ({ itemId }) => Message.PressedPin({ itemId }),
      },
      props: {
        adding: reread?.kind === "foods" && reread.state === "going",
        at,
        corrects: !journal,
        meal,
        pinned,
        splits: journal,
        thumbnail: !journal,
        tip,
      },
    });

    const body = h.view.children(
      (failed !== null || h.props.failed) && trouble,
      plate
    );

    return h.view.style({ flex: 1 }).children(
      Scroll(h, { sheet: true })
        // What is being typed stays above the keyboard. The log sheet makes
        // room for it by itself, and twice would leave a band of nothing.
        .prop("automaticallyAdjustKeyboardInsets", journal)
        .contentContainerStyle({ paddingBottom: 24, paddingHorizontal: 0 })
        .children(
          h.slots.above,
          journal
            ? body.style({
                backgroundColor: color.background,
                borderTopLeftRadius: radius.card,
                borderTopRightRadius: radius.card,
                marginTop: -26,
                paddingTop: space.md,
              })
            : body
        ),
      (foot || removed !== null) &&
        BottomBar(h).children(
          removed !== null &&
            UndoRow(h, {
              key: removed.id,
              onEmit: {
                Expired: () => Message.ForgotRemoved(),
                Undone: () => Message.UndidRemove(),
              },
              props: { name: removed.name },
            }),
          h.slots.foot
        ),
      adding &&
        AddFood(h, {
          onEmit: {
            Closed: () => Message.ClosedAdd(),
            Described: ({ text }) =>
              Message.Edited({ edit: MealEdit.Described({ text }) }),
            Picked: ({ food }) =>
              Message.Edited({ edit: MealEdit.Added({ food }) }),
          },
          props: { asks: true },
        })
    );
  },
});
