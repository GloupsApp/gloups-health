import { z } from 'zod';
import { mealTypeSchema, type MealType } from './meal';
import { plannedIngredientSchema } from './planned';
import { applianceSchema } from './kitchen';
import { isoDateSchema } from './day-window';

/** Food kept cold at 0-4°C holds three days (ANSES); past that, a box goes to the freezer. */
export const FRIDGE_DAYS = 3;

/** The moments a session fills: a snack box is the dessert. */
export const batchMomentSchema = z.enum(['lunch', 'dinner', 'snack']);

/** One dish cooked in quantity, then split into boxes of equal portions. */
export const batchRecipeSchema = z.object({
  title: z.string().min(1),
  /** One line on what makes it good to eat; empty on sessions composed before it was asked for. */
  why: z.string().default(''),
  /**
   * The only moment its boxes fill, so each box is sized for that meal. Null on
   * sessions composed before dishes had one: they fill lunches and dinners alike.
   */
  mealType: batchMomentSchema.nullable().default(null),
  portions: z.number().int().positive(),
  /** Per portion, which is per box. */
  totalKcal: z.number().int().nonnegative(),
  proteinG: z.number().nonnegative(),
  carbG: z.number().nonnegative(),
  fatG: z.number().nonnegative(),
  fiberG: z.number().nonnegative(),
  appliances: z.array(applianceSchema),
  /** Whether a box of it survives the freezer. */
  freezes: z.boolean(),
  /** How to bring a box back to the table: "3 min au micro-ondes, couvercle entrouvert". */
  reheat: z.string().min(1),
  /** Added on the day rather than in the box, or null: "la feta au moment de manger". */
  finish: z.string().nullable(),
});

/**
 * One line of the session, across all recipes. A passive step runs on its own
 * (the oven, a simmer) and is where the next active steps slot in.
 */
export const batchStepSchema = z.object({
  text: z.string().min(1),
  minutes: z.number().int().positive(),
  appliance: applianceSchema.nullable(),
  passive: z.boolean(),
  /** Index into the recipes, or null for work shared by several. */
  recipe: z.number().int().nonnegative().nullable(),
});

/** A line of the session's shopping, with the dishes it goes into. */
export const batchShoppingSchema = plannedIngredientSchema.extend({
  /** Indices into the recipes. */
  recipes: z.array(z.number().int().nonnegative()).default([]),
});

/** What the model writes; the boxes are dealt out afterwards, by the server. */
export const batchAnswerSchema = z.object({
  recipes: z.array(batchRecipeSchema),
  steps: z.array(batchStepSchema),
  /** Every recipe's ingredients merged into one list, for all the portions. */
  shopping: z.array(batchShoppingSchema),
});

export const batchSlotSchema = z.object({
  date: isoDateSchema,
  mealType: mealTypeSchema,
});

export const batchBoxSchema = batchSlotSchema.extend({
  recipe: z.number().int().nonnegative(),
  storage: z.enum(['fridge', 'freezer']),
});

export const batchRequestSchema = z
  .object({
    cookDate: isoDateSchema,
    slots: z.array(batchSlotSchema).min(2).max(21),
    /** Everyone the session cooks for; only the person's own boxes are planned. */
    people: z.number().int().min(1).max(8).default(1),
    /** Boxes filled raw or half done and cooked in the box on the day: a shorter session. */
    inBox: z.boolean().default(false),
  })
  .refine((request) => request.slots.every((slot) => slot.date >= request.cookDate), {
    message: 'slot_before_cooking',
    path: ['slots'],
  });

export const batchSchema = batchAnswerSchema.extend({
  id: z.string(),
  cookDate: z.string(),
  /** How long the session may last, all steps included, set from the number of dishes. */
  minutes: z.number().int(),
  people: z.number().int().default(1),
  inBox: z.boolean().default(false),
  boxes: z.array(batchBoxSchema),
  /** Set once the boxes are planned and the shopping is on the list. */
  confirmed: z.boolean(),
});

export type BatchMoment = z.infer<typeof batchMomentSchema>;
export type BatchRecipe = z.infer<typeof batchRecipeSchema>;
export type BatchStep = z.infer<typeof batchStepSchema>;
export type BatchAnswer = z.infer<typeof batchAnswerSchema>;
export type BatchSlot = z.infer<typeof batchSlotSchema>;
export type BatchBox = z.infer<typeof batchBoxSchema>;
export type BatchRequest = z.infer<typeof batchRequestSchema>;
export type Batch = z.infer<typeof batchSchema>;

/**
 * How many dishes fill a moment's boxes: one up to three boxes, two beyond,
 * and a single dessert whatever the count.
 */
export function dishesFor(mealType: BatchMoment, boxes: number): number {
  if (boxes === 0) return 0;
  return mealType === 'snack' || boxes <= 3 ? 1 : 2;
}

/**
 * Deals the boxes out over the slots, in time order: each dish only fills the
 * moment it was written for, the same moment on consecutive days gets a
 * different dish where the portions allow it, and a box eaten more than
 * FRIDGE_DAYS after the session goes to the freezer, or is not made at all
 * when its dish does not freeze.
 */
export function dealBoxes(recipes: BatchRecipe[], slots: BatchSlot[], cookDate: string): BatchBox[] {
  const left = recipes.map((recipe) => recipe.portions);
  const cooked = Date.parse(`${cookDate}T00:00:00Z`);
  const order = { breakfast: 0, lunch: 1, snack: 2, dinner: 3 };
  const sorted = [...slots].sort(
    (a, b) => a.date.localeCompare(b.date) || order[a.mealType] - order[b.mealType],
  );

  const boxes: BatchBox[] = [];
  const previous = new Map<MealType, number>();
  for (const slot of sorted) {
    // Nothing cooked yet to put in it.
    if (slot.date < cookDate) continue;
    const late = (Date.parse(`${slot.date}T00:00:00Z`) - cooked) / 86_400_000 > FRIDGE_DAYS;
    const open = recipes
      .map((recipe, index) => index)
      .filter((index) => {
        const moment = recipes[index].mealType;
        return (
          left[index] > 0 &&
          (!late || recipes[index].freezes) &&
          (moment === null ? slot.mealType !== 'snack' : moment === slot.mealType)
        );
      });
    const fresh = open.filter((index) => index !== previous.get(slot.mealType));
    const pool = fresh.length > 0 ? fresh : open;
    if (pool.length === 0) continue;
    // The dish with the most boxes left, other than the same moment's last one when possible.
    const pick = pool.reduce((best, index) => (left[index] > left[best] ? index : best));
    left[pick] -= 1;
    previous.set(slot.mealType, pick);
    boxes.push({ ...slot, recipe: pick, storage: late ? 'freezer' : 'fridge' });
  }
  return boxes;
}
