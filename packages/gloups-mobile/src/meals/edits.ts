import type { Draft } from "@gloups/client/Write";
import { AddFoods } from "@gloups/domain/Day/AddFoods.command";
import { AskEstimate } from "@gloups/domain/Day/AskEstimate.command";
import { ConfirmCooking } from "@gloups/domain/Day/ConfirmCooking.command";
import { ConfirmMealItem } from "@gloups/domain/Day/ConfirmMealItem.command";
import { type DayId, dayOf } from "@gloups/domain/Day/Day.id";
import { EditMeal } from "@gloups/domain/Day/EditMeal.command";
import type { DayMeal } from "@gloups/domain/Day/Meal";
import { MoveMeal } from "@gloups/domain/Day/MoveMeal.command";
import { RemoveMealItem } from "@gloups/domain/Day/RemoveMealItem.command";
import { ResizeMealItem } from "@gloups/domain/Day/ResizeMealItem.command";
import { SplitMeal } from "@gloups/domain/Day/SplitMeal.command";
import { SwapMealItem } from "@gloups/domain/Day/SwapMealItem.command";
import { TipAction as Tip, type TipAction } from "@gloups/domain/Library/tips";
import { personOf } from "@gloups/domain/owned";
import { dayKey, Instant } from "@gloups/domain/rules/calendar";
import type { Language } from "@gloups/domain/rules/language";
import { MealType, Serving } from "@gloups/domain/rules/meal";
import { placeInSlot, type Placement } from "@gloups/domain/rules/slot";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as UiSchema from "effect/ui/UiSchema";

const itemId = Schema.String;

/** What a person changes on a meal that is there. */
export const MealEdit = UiSchema.TaggedEnum({
  Resized: {
    itemId,
    quantity: Schema.Finite,
    /** The same portion in other words, when it changes. */
    unit: Schema.optional(Schema.String),
  },
  Swapped: { itemId, name: Schema.String },
  /** The food the model was unsure of was right. */
  Confirmed: { itemId },
  Removed: { itemId },
  /** The food was really a meal of its own. */
  SplitOff: { itemId },
  /** Whether it was cooked with the fat the estimate assumed. */
  Cooked: { fat: Schema.Boolean },
  /** The hour follows the moment. */
  Filed: { mealType: MealType },
  /** The day follows the hour. */
  Eaten: { at: Instant },
  Added: { food: Serving },
  /** A food to add, for the model to read. */
  Described: { text: Schema.String },
  /** What was wrong with the whole meal, for the model to read. */
  Corrected: { text: Schema.String },
  TookTip: { action: Tip },
});
export type MealEdit = typeof MealEdit.Type;

export interface Editing {
  readonly edit: MealEdit;
  readonly day: DayId;
  readonly meal: DayMeal;
  /** The person's latest meals, which tell the hours they keep. */
  readonly recent: Placement["recent"];
  readonly zone: string;
  readonly language: Language;
  /** A name nothing has yet, for what the change brings about. */
  readonly name: string;
}

/** What was written, cut to what the journal takes of it. */
export const sentence = (text: string): string =>
  Str.slice(Str.trim(text), 0, 1000);

/** The most the journal takes of one food: ten kilos. */
const MOST = 10_000;

const taken = (
  action: TipAction,
  on: { readonly day: DayId; readonly mealId: string }
): Draft => {
  // A choice, so nothing is learned from it: the estimate was not wrong.
  const said = { ...on, choice: true, itemId: action.itemId };

  switch (action.kind) {
    case "resize":
      return {
        write: ResizeMealItem.make({ ...said, quantity: action.quantity }),
      };
    case "remove":
      return { write: RemoveMealItem.make(said) };
    case "swap":
      return { write: SwapMealItem.make({ ...said, name: action.name }) };
  }
};

/** The write that makes a change, or null when there is nothing to change. */
export const draftOf = ({
  day,
  edit,
  language,
  meal,
  name,
  recent,
  zone,
}: Editing): Draft | null => {
  const on = { day, mealId: meal.id };
  const ask = (aim: AskEstimate["aim"]): Draft => ({
    write: AskEstimate.make({
      ...on,
      aim,
      eatenAt: meal.eatenAt,
      language,
      readingId: name,
    }),
  });

  return MealEdit.match(edit, {
    Added: ({ food }): Draft | null => ({
      meal,
      write: AddFoods.make({ ...on, items: [food] }),
    }),
    Confirmed: ({ itemId: line }) => ({
      write: ConfirmMealItem.make({ ...on, itemId: line }),
    }),
    Cooked: ({ fat }) => ({ write: ConfirmCooking.make({ ...on, fat }) }),
    Corrected: ({ text }) => ask({ _tag: "Correction", text: sentence(text) }),
    Described: ({ text }) => ask({ _tag: "MoreFoods", text: sentence(text) }),
    Eaten: ({ at }) => {
      const to = dayOf(personOf(day), dayKey(at, zone));

      if (at === meal.eatenAt) {
        return null;
      }

      return to === day
        ? { write: EditMeal.make({ ...on, eatenAt: at }) }
        : {
            meal,
            write: MoveMeal.make({
              eatenAt: at,
              from: day,
              mealId: meal.id,
              mealType: meal.mealType,
              to,
            }),
          };
    },
    Filed: ({ mealType }) =>
      mealType === meal.mealType
        ? null
        : {
            write: EditMeal.make({
              ...on,
              eatenAt: placeInSlot({
                loggedAt: meal.eatenAt,
                mealType,
                recent,
                timeZone: zone,
              }),
              mealType,
            }),
          },
    Removed: ({ itemId: line }) => ({
      write: RemoveMealItem.make({ ...on, itemId: line }),
    }),
    Resized: ({ itemId: line, quantity, unit }) =>
      quantity > 0
        ? {
            write: ResizeMealItem.make({
              ...on,
              itemId: line,
              quantity: Math.min(quantity, MOST),
              ...(unit === undefined ? {} : { unit }),
            }),
          }
        : null,
    SplitOff: ({ itemId: line }) => ({
      write: SplitMeal.make({ ...on, itemIds: [line], newMealId: name }),
    }),
    Swapped: ({ itemId: line, name: other }) => ({
      write: SwapMealItem.make({ ...on, itemId: line, name: other }),
    }),
    TookTip: ({ action }) => taken(action, on),
  });
};
