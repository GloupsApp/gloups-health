import * as Native from "@effect/ui-native/Native";
import { GloupsUI } from "@gloups/client/GloupsUI";
import * as Arr from "effect/Array";
import * as Schema from "effect/Schema";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { GloupMark } from "#drawings/GloupMark";
import { t } from "#i18n/index";
import { Text } from "#kit/Text";

import { isPlateRead } from "../thread.ts";
import { PlateCard } from "./PlateCard.ts";
import { Said } from "./Said.ts";
import { TouchedMeal } from "./TouchedMeal.ts";

const MealNamed = { mealId: Schema.String };

const Message = UiSchema.TaggedEnum({
  PressedMeal: MealNamed,
  PressedNote: {},
  PressedUndo: MealNamed,
});

export const TurnEvents = UiSchema.TaggedEnum({
  /** Put the plate in the journal. */
  Noted: {},
  Opened: MealNamed,
  /** Take the meal back out of the journal. */
  Undone: MealNamed,
});

/** A question, and once the coach is done with it, the answer and what came of it. */
export const Turn = Native.component({
  name: "Turn",
  props: Schema.Struct({
    turn: GloupsUI.Conversation.SnapshotSchema.fields.state.from.members[0]
      .fields.turns.value,
    /** The time to write above it. */
    stamp: Schema.NullOr(Schema.String),
    /** The plate is about to be noted. */
    noting: Schema.Boolean,
    /** The meals the person has just taken back, which the conversation has not heard of. */
    removed: Schema.Array(Schema.String),
  }),
  model: Schema.Null,
  message: Message,
  events: TurnEvents,
  reads: { app: Ambient },
}).make({
  init: () => null,
  update: {
    PressedMeal: ($, meal) => $.emit(TurnEvents.Opened(meal)),
    PressedNote: ($) => $.emit(TurnEvents.Noted()),
    PressedUndo: ($, meal) => $.emit(TurnEvents.Undone(meal)),
  },
  view: (h) => {
    const { language } = h.reads.app;
    const { noting, removed, stamp, turn } = h.props;
    const { meals, plate, question, status, text } = turn;

    const said = (who: "coach" | "you", content: string) =>
      Said(h, { mine: who === "you", text: content }).props({
        accessibilityLabel: t(language, `planning.coach.bubble.${who}`, {
          content,
        }),
        accessible: true,
      });

    return h.view.style({ gap: 8 }).children(
      stamp !== null &&
        Text(h, "caption", "inkSecondary")
          .style({ fontSize: 12, marginTop: 4, textAlign: "center" })
          .children(stamp),
      said("you", question).style({ alignSelf: "flex-end", maxWidth: "78%" }),
      status !== "open" &&
        h.view
          .style({ alignSelf: "flex-start", gap: 6, maxWidth: "84%" })
          .children(
            text !== "" &&
              h.view
                .style({
                  alignItems: "flex-end",
                  alignSelf: "flex-start",
                  flexDirection: "row",
                  gap: 6,
                })
                .children(
                  GloupMark(h, { props: { enter: false, size: 26 } }),
                  said("coach", text)
                ),
            plate !== null &&
              PlateCard(h, {
                busy: noting || isPlateRead(turn),
                noted: plate.mealId !== null && !isPlateRead(turn),
                onNote: Message.PressedNote(),
                plate,
              }),
            Arr.map(meals, (meal, index) =>
              TouchedMeal(h, {
                gone:
                  meal.undone ||
                  meal.action === "removed" ||
                  Arr.contains(removed, meal.id),
                id: String(index),
                meal,
                onOpen: Message.PressedMeal({ mealId: meal.id }),
                onUndo: Message.PressedUndo({ mealId: meal.id }),
              }).key(String(index))
            )
          )
    );
  },
});
