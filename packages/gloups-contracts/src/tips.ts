import * as Schema from 'effect/Schema';
import { text, atLeast, positiveUpTo, integerAtLeast, list } from './schema';

export const tipKindSchema = Schema.Literals(['resize', 'remove', 'swap']);

/**
 * What the model proposes for a meal just logged. Flat rather than a union,
 * and lines named by their number: both are what a model fills in reliably.
 */
export const tipAnswerSchema = Schema.Struct({
  tips: list(
      Schema.Struct({
        /** One sentence, said to the person. */
        text: text(1, 160),
        kind: tipKindSchema,
        /** The line it acts on, counted from 1 in the order it was given. */
        line: integerAtLeast(1),
        /** The new quantity, in the line's own unit; 0 unless resizing. */
        quantity: atLeast(0),
        /** One of the line's alternatives; empty unless swapping. */
        name: Schema.String,
      }),
    { max: 3 },
  ),
});

export const tipActionSchema = Schema.Struct({
  kind: tipKindSchema,
  itemId: text(1),
  quantity: Schema.optionalKey(positiveUpTo(10000)),
  name: Schema.optionalKey(text(1, 120)),
});

/** A proposal as the phone gets it: what it does, and what it moves, counted by the server. */
export const mealTipSchema = Schema.Struct({
  text: Schema.String,
  action: tipActionSchema,
  deltaKcal: Schema.Int,
  deltaProteinG: Schema.Finite,
});

export type TipAnswer = typeof tipAnswerSchema.Type;
export type TipAction = typeof tipActionSchema.Type;
export type MealTip = typeof mealTipSchema.Type;
