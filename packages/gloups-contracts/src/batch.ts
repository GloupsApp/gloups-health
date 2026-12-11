import * as Arr from 'effect/Array';
import { dual, pipe } from 'effect/Function';
import * as Str from 'effect/String';
import * as Schema from 'effect/Schema';
import { text, nonNegative, nonNegativeInt, positiveInt, integerBetween, list, withDefault } from './schema';
import { mealTypeSchema, type MealType } from './meal';
import { plannedIngredientSchema } from './planned';
import { applianceSchema } from './kitchen';
import { isoDateSchema } from './day-window';

/** Food kept cold at 0-4°C holds three days (ANSES); past that, a box goes to the freezer. */
export const FRIDGE_DAYS = 3;

/** The moments a session fills: a snack box is the dessert. */
export const batchMomentSchema = Schema.Literals(['lunch', 'dinner', 'snack']);

/** One dish cooked in quantity, then split into boxes of equal portions. */
export const batchRecipeSchema = Schema.Struct({
  title: text(1),
  /** One line on what makes it good to eat; empty on sessions composed before it was asked for. */
  why: withDefault(Schema.String, ''),
  /**
   * The only moment its boxes fill, so each box is sized for that meal. Null on
   * sessions composed before dishes had one: they fill lunches and dinners alike.
   */
  mealType: withDefault(Schema.NullOr(batchMomentSchema), null),
  portions: positiveInt,
  /** Per portion, which is per box. */
  totalKcal: nonNegativeInt,
  proteinG: nonNegative,
  carbG: nonNegative,
  fatG: nonNegative,
  fiberG: nonNegative,
  appliances: list(applianceSchema),
  /** Whether a box of it survives the freezer. */
  freezes: Schema.Boolean,
  /** How to bring a box back to the table: "3 min au micro-ondes, couvercle entrouvert". */
  reheat: text(1),
  /** Added on the day rather than in the box, or null: "la feta au moment de manger". */
  finish: Schema.NullOr(Schema.String),
});

/**
 * One line of the session, across all recipes. A passive step runs on its own
 * (the oven, a simmer) and is where the next active steps slot in.
 */
export const batchStepSchema = Schema.Struct({
  text: text(1),
  minutes: positiveInt,
  appliance: Schema.NullOr(applianceSchema),
  passive: Schema.Boolean,
  /** Index into the recipes, or null for work shared by several. */
  recipe: Schema.NullOr(nonNegativeInt),
});

/** A line of the session's shopping, with the dishes it goes into. */
export const batchShoppingSchema = Schema.Struct({
  ...plannedIngredientSchema.fields,
  /** Indices into the recipes. */
  recipes: withDefault(list(nonNegativeInt), []),
});

/** What the model writes; the boxes are dealt out afterwards, by the server. */
export const batchAnswerSchema = Schema.Struct({
  recipes: list(batchRecipeSchema),
  steps: list(batchStepSchema),
  /** Every recipe's ingredients merged into one list, for all the portions. */
  shopping: list(batchShoppingSchema),
});

export const batchSlotSchema = Schema.Struct({
  date: isoDateSchema,
  mealType: mealTypeSchema,
});

export const batchBoxSchema = Schema.Struct({
  ...batchSlotSchema.fields,
  recipe: nonNegativeInt,
  storage: Schema.Literals(['fridge', 'freezer']),
});

export const batchRequestSchema = Schema.Struct({
  cookDate: isoDateSchema,
  slots: list(batchSlotSchema, { min: 2, max: 21 }),
  /** Everyone the session cooks for; only the person's own boxes are planned. */
  people: withDefault(integerBetween(1, 8), 1),
  /** Boxes filled raw or half done and cooked in the box on the day: a shorter session. */
  inBox: withDefault(Schema.Boolean, false),
}).check(
  Schema.makeFilter((request) => Arr.every(request.slots, (slot) => slot.date >= request.cookDate), {
    message: 'slot_before_cooking',
  }),
);

export const batchSchema = Schema.Struct({
  ...batchAnswerSchema.fields,
  id: Schema.String,
  cookDate: Schema.String,
  /** How long the session may last, all steps included, set from the number of dishes. */
  minutes: Schema.Int,
  people: withDefault(Schema.Int, 1),
  inBox: withDefault(Schema.Boolean, false),
  boxes: list(batchBoxSchema),
  /** Set once the boxes are planned and the shopping is on the list. */
  confirmed: Schema.Boolean,
});

export type BatchMoment = typeof batchMomentSchema.Type;
export type BatchRecipe = typeof batchRecipeSchema.Type;
export type BatchStep = typeof batchStepSchema.Type;
export type BatchAnswer = typeof batchAnswerSchema.Type;
export type BatchSlot = typeof batchSlotSchema.Type;
export type BatchBox = typeof batchBoxSchema.Type;
export type BatchRequest = typeof batchRequestSchema.Type;
export type Batch = typeof batchSchema.Type;

/**
 * How many dishes fill a moment's boxes: one up to three boxes, two beyond,
 * and a single dessert whatever the count.
 */
export const dishesFor: {
  (boxes: number): (mealType: BatchMoment) => number;
  (mealType: BatchMoment, boxes: number): number;
} = dual(2, (mealType: BatchMoment, boxes: number): number => {
  if (boxes === 0) return 0;
  return mealType === 'snack' || boxes <= 3 ? 1 : 2;
});

/**
 * Deals the boxes out over the slots, in time order: each dish only fills the
 * moment it was written for, the same moment on consecutive days gets a
 * different dish where the portions allow it, and a box eaten more than
 * FRIDGE_DAYS after the session goes to the freezer, or is not made at all
 * when its dish does not freeze.
 */
export const dealBoxes: {
  (slots: BatchSlot[], cookDate: string): (recipes: BatchRecipe[]) => BatchBox[];
  (recipes: BatchRecipe[], slots: BatchSlot[], cookDate: string): BatchBox[];
} = dual(3, (recipes: BatchRecipe[], slots: BatchSlot[], cookDate: string): BatchBox[] => {
  const left = Arr.map(recipes, (recipe) => recipe.portions);
  const cooked = Date.parse(`${cookDate}T00:00:00Z`);
  const order = { breakfast: 0, lunch: 1, snack: 2, dinner: 3 };
  const sorted = [...slots].sort(
    (a, b) => Str.localeCompare(a.date, b.date) || order[a.mealType] - order[b.mealType],
  );

  const boxes: BatchBox[] = [];
  const previous = new Map<MealType, number>();
  for (const slot of sorted) {
    // Nothing cooked yet to put in it.
    if (slot.date < cookDate) continue;
    const late = (Date.parse(`${slot.date}T00:00:00Z`) - cooked) / 86_400_000 > FRIDGE_DAYS;
    const open = pipe(
      recipes,
      Arr.map((_recipe, index) => index),
      Arr.filter((index) => {
        const moment = recipes[index].mealType;
        return (
          left[index] > 0 &&
          (!late || recipes[index].freezes) &&
          (moment === null ? slot.mealType !== 'snack' : moment === slot.mealType)
        );
      }),
    );
    const fresh = Arr.filter(open, (index) => index !== previous.get(slot.mealType));
    const pool = fresh.length > 0 ? fresh : open;
    if (pool.length === 0) continue;
    // The dish with the most boxes left, other than the same moment's last one when possible.
    const pick = Arr.reduce(pool, pool[0], (best, index) => (left[index] > left[best] ? index : best));
    left[pick] -= 1;
    previous.set(slot.mealType, pick);
    boxes.push({ ...slot, recipe: pick, storage: late ? 'freezer' : 'fridge' });
  }
  return boxes;
});
