import { z } from 'zod';

export const tipKindSchema = z.enum(['resize', 'remove', 'swap']);

/**
 * What the model proposes for a meal just logged. Flat rather than a union,
 * and lines named by their number: both are what a model fills in reliably.
 */
export const tipAnswerSchema = z.object({
  tips: z
    .array(
      z.object({
        /** One sentence, said to the person. */
        text: z.string().min(1).max(160),
        kind: tipKindSchema,
        /** The line it acts on, counted from 1 in the order it was given. */
        line: z.number().int().min(1),
        /** The new quantity, in the line's own unit; 0 unless resizing. */
        quantity: z.number().min(0),
        /** One of the line's alternatives; empty unless swapping. */
        name: z.string(),
      }),
    )
    .max(3),
});

export const tipActionSchema = z.object({
  kind: tipKindSchema,
  itemId: z.string().min(1),
  quantity: z.number().positive().max(10000).optional(),
  name: z.string().min(1).max(120).optional(),
});

/** A proposal as the phone gets it: what it does, and what it moves, counted by the server. */
export const mealTipSchema = z.object({
  text: z.string(),
  action: tipActionSchema,
  deltaKcal: z.number().int(),
  deltaProteinG: z.number(),
});

export type TipAnswer = z.infer<typeof tipAnswerSchema>;
export type TipAction = z.infer<typeof tipActionSchema>;
export type MealTip = z.infer<typeof mealTipSchema>;
