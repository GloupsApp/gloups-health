import { z } from 'zod';
import { plannedIngredientSchema } from './planned';
import { batchSlotSchema } from './batch';
import { applianceSchema } from './kitchen';

/** A meal Gloups proposes for a slot that is still empty. */
export const mealIdeaSchema = z.object({
  title: z.string().min(1),
  /** One line on what makes it good to eat: the sauce, the crunch, the spice. */
  why: z.string().min(1),
  minutes: z.number().int().positive(),
  /** What it cooks in, from the person's own kitchen. */
  appliances: z.array(applianceSchema).default([]),
  totalKcal: z.number().int().nonnegative(),
  proteinG: z.number().nonnegative(),
  carbG: z.number().nonnegative(),
  fatG: z.number().nonnegative(),
  fiberG: z.number().nonnegative(),
  ingredients: z.array(plannedIngredientSchema),
  /** How to cook it, in order, one short sentence a step. */
  steps: z.array(z.string().min(1)).max(8).default([]),
});

export const mealIdeasSchema = z.object({
  ideas: z.array(mealIdeaSchema),
});

export type MealIdea = z.infer<typeof mealIdeaSchema>;

/** A week asked for at once: every slot gets its meal in one answer. */
export const weekRequestSchema = z.object({
  slots: z.array(batchSlotSchema).min(1).max(21),
});

/** What the model writes for a week: one meal per slot, by the slot's index. */
export const weekAnswerSchema = z.object({
  meals: z.array(mealIdeaSchema.extend({ slot: z.number().int().nonnegative() })),
});

export type WeekRequest = z.infer<typeof weekRequestSchema>;
export type WeekMeal = z.infer<typeof weekAnswerSchema>['meals'][number];
