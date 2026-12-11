import {
  dishesFor,
  FRIDGE_DAYS,
  inPantry,
  mealTargetKcal,
  type Batch,
  type BatchAnswer,
  type BatchMoment,
  type BatchRecipe,
  type BatchSlot,
  type MealType,
} from '@gloups/contracts';
import type { Language } from '../../shared/domain/language';
import { Array as Arr, Option, pipe, Schema, String as Str } from 'effect';
import { dual } from 'effect/Function';
import type { SlotContent } from './planned-meal';

export const BatchId = Schema.String.pipe(Schema.brand('BatchId'));
export type BatchId = typeof BatchId.Type;

const MOMENTS: BatchMoment[] = ['lunch', 'dinner', 'snack'];
/** Half an hour a dish, as they cook side by side, plus the setting up and the boxing. */
const MINUTES_PER_DISH = 30;
/** Cooked in the box on the day, a dish only needs cutting and filling. */
const MINUTES_PER_DISH_IN_BOX = 15;
const MINUTES_AROUND = 30;
const MAX_MINUTES = 180;
export const DAY_MS = 86_400_000;
/** A proposal older than this is not waiting for anyone any more. */
export const DRAFT_MS = 2 * 60 * 60 * 1000;
/** A session stays current for the week after it is cooked. */
export const CURRENT_MS = 7 * DAY_MS;

export interface BatchMomentTarget {
  mealType: BatchMoment;
  boxes: number;
  fridgeBoxes: number;
  dishes: number;
  kcalPerBox: number;
  proteinPerBox: number;
  carbPerBox: number;
  fatPerBox: number;
  fiberPerBox: number;
}

/** An ordinary day's budget, which a box takes its part of. */
export interface DayBudget {
  readonly baseBudgetKcal: number;
  readonly proteinG: number;
  readonly carbG: number;
  readonly fatG: number;
  readonly fiberG: number;
}

export interface BatchLine {
  readonly name: string;
  readonly quantity: string | null;
  readonly alternative: string | null;
  readonly usedFor: string | null;
}

export const momentTargets: {
  (cookDate: string, budget: DayBudget, skipped: MealType[]): (slots: readonly BatchSlot[]) => BatchMomentTarget[];
  (slots: readonly BatchSlot[], cookDate: string, budget: DayBudget, skipped: MealType[]): BatchMomentTarget[];
} = dual(4, (slots: readonly BatchSlot[], cookDate: string, budget: DayBudget, skipped: MealType[]) => {
  const cooked = Date.parse(`${cookDate}T00:00:00Z`);
  const moments = Arr.map(MOMENTS, (mealType) => {
    const own = Arr.filter(slots, (slot) => slot.mealType === mealType);
    // A box is the size of the same meal cooked on the day: its part of an ordinary day.
    const base = budget.baseBudgetKcal;
    const kcal = mealTargetKcal({ mealType, budgetKcal: base, remainingKcal: base, settled: [], skipped });
    const part = kcal / base;
    return {
      mealType,
      boxes: own.length,
      fridgeBoxes: Arr.filter(
        own,
        (slot) => (Date.parse(`${slot.date}T00:00:00Z`) - cooked) / DAY_MS <= FRIDGE_DAYS,
      ).length,
      dishes: dishesFor(mealType, own.length),
      kcalPerBox: kcal,
      proteinPerBox: Math.round(budget.proteinG * part),
      carbPerBox: Math.round(budget.carbG * part),
      fatPerBox: Math.round(budget.fatG * part),
      fiberPerBox: Math.round(budget.fiberG * part),
    };
  });
  return Arr.filter(moments, (moment) => moment.boxes > 0);
});

export const sessionMinutes: {
  (inBox: boolean): (moments: readonly BatchMomentTarget[]) => number;
  (moments: readonly BatchMomentTarget[], inBox: boolean): number;
} = dual(2, (moments: readonly BatchMomentTarget[], inBox: boolean): number => {
  const dishes = Arr.reduce(moments, 0, (total, moment) => total + moment.dishes);
  return Math.min(MAX_MINUTES, MINUTES_AROUND + dishes * (inBox ? MINUTES_PER_DISH_IN_BOX : MINUTES_PER_DISH));
});

/** A step pointing past the dishes would name one that does not exist. */
export function withoutStraySteps(answer: BatchAnswer): BatchAnswer {
  return {
    ...answer,
    steps: Arr.filter(answer.steps, (one) => one.recipe === null || one.recipe < answer.recipes.length),
  };
}

/** The dishes a line goes into, as the list shows them under its name. */
export const usedFor: {
  (recipes: number[]): (batch: Batch) => string | null;
  (batch: Batch, recipes: number[]): string | null;
} = dual(2, (batch: Batch, recipes: number[]): string | null => {
  const titles = pipe(
    [...new Set(recipes)],
    Arr.map((index) => batch.recipes[index]?.title),
    Arr.filter((title): title is string => title !== undefined),
    // "Chili sin carne, riz" reads as "Chili sin carne" once it is a tag.
    Arr.map((title) => Str.trim(Str.split(title, ',')[0])),
  );
  return titles.length === 0 ? null : Arr.join(titles, ', ');
});

const BOX_WORDS: Record<Language, { freezer: string; fridge: string; finish: string }> = {
  fr: {
    freezer: 'Au congélateur, à passer au frigo la veille au soir.',
    fridge: 'Au frigo.',
    finish: 'Au moment de manger',
  },
  en: {
    freezer: 'In the freezer. Move it to the fridge the night before.',
    fridge: 'In the fridge.',
    finish: 'Right before eating',
  },
};

/**
 * What a box says on its lid: where it waits and how it comes back. The app
 * shows it as it is, so it is written in the person's language.
 */
function boxNote(recipe: BatchRecipe, storage: 'fridge' | 'freezer', language: Language): string {
  const words = BOX_WORDS[language];
  const finish = recipe.finish === null ? '' : ` ${words.finish}: ${Str.replace(recipe.finish, /\.$/, '')}.`;
  return `${words[storage]} ${Str.replace(recipe.reheat, /\.$/, '')}.${finish}`;
}

/**
 * The plan with one dish written anew: its steps take the old dish's place in
 * the thread, and its shopping joins the list. A line the old dish shared with
 * another keeps its quantity, which may leave a little extra in the basket.
 */
export const replaceDish: {
  (index: number, dish: BatchAnswer): (plan: BatchAnswer) => BatchAnswer;
  (plan: BatchAnswer, index: number, dish: BatchAnswer): BatchAnswer;
} = dual(3, (plan: BatchAnswer, index: number, dish: BatchAnswer): BatchAnswer => {
  const old = plan.recipes[index];
  const recipes = Arr.map(plan.recipes, (recipe, at) =>
    at === index ? { ...dish.recipes[0], mealType: old.mealType, portions: old.portions } : recipe,
  );

  const kept = Arr.filter(plan.steps, (step) => step.recipe !== index);
  // No step of its own before: the new ones go ahead of the boxing, which comes last.
  const at = Option.getOrElse(
    Arr.findFirstIndex(plan.steps, (step) => step.recipe === index),
    () => Math.max(0, kept.length - 1),
  );
  const own = Arr.map(dish.steps, (step) => ({ ...step, recipe: index }));
  const steps = [...kept.slice(0, at), ...own, ...kept.slice(at)];

  const shopping = pipe(
    plan.shopping,
    Arr.filter((line) => line.recipes.length === 0 || Arr.some(line.recipes, (one) => one !== index)),
    Arr.map((line) => ({ ...line, recipes: Arr.filter(line.recipes, (one) => one !== index) })),
  );
  for (const line of dish.shopping) {
    const name = Str.toLowerCase(line.name);
    const same = Option.getOrUndefined(Arr.findFirst(shopping, (one) => Str.toLowerCase(one.name) === name));
    if (same === undefined) {
      shopping.push({ ...line, recipes: [index] });
      continue;
    }
    same.recipes.push(index);
    same.quantity =
      Arr.join(
        Arr.filter([same.quantity, line.quantity], (part): part is string => part !== null),
        ' + ',
      ) || null;
  }

  return { recipes, steps, shopping };
});

/** What a box puts in its slot. What the slot already says of the dish stays. */
type Box = Batch['boxes'][number];
type BoxContent = Omit<SlotContent, 'description' | 'steps'>;

export const boxContent: {
  (box: Box, language: Language): (batch: Batch) => BoxContent;
  (batch: Batch, box: Box, language: Language): BoxContent;
} = dual(3, (batch: Batch, box: Box, language: Language): BoxContent => {
  const recipe = batch.recipes[box.recipe];
  return {
    title: recipe.title,
    totalKcal: recipe.totalKcal,
    proteinG: recipe.proteinG,
    carbG: recipe.carbG,
    fatG: recipe.fatG,
    fiberG: recipe.fiberG,
    minutes: null,
    // Bought once for the session, not once per box.
    ingredients: [],
    doneMealId: null,
    batchId: batch.id,
    note: boxNote(recipe, box.storage, language),
  };
});

/**
 * What the session adds to the list, and what is already waiting there and
 * joins it rather than being bought twice. The pantry stays out of both.
 */
type Pantry = Parameters<typeof inPantry>[1];
type SessionShopping = { readonly fresh: BatchLine[]; readonly joining: BatchLine[] };

export const sessionShopping: {
  (waiting: readonly string[], pantry: Pantry): (batch: Batch) => SessionShopping;
  (batch: Batch, waiting: readonly string[], pantry: Pantry): SessionShopping;
} = dual(3, (batch: Batch, waiting: readonly string[], pantry: Pantry): SessionShopping => {
  const known = new Set(Arr.map(waiting, Str.toLowerCase));
  const lines = pipe(
    batch.shopping,
    Arr.filter((line) => !inPantry(line.name, pantry)),
    Arr.map((line) => ({
      name: line.name,
      quantity: line.quantity,
      alternative: line.alternative,
      usedFor: usedFor(batch, line.recipes),
    })),
  );
  return {
    fresh: Arr.filter(lines, (line) => !known.has(Str.toLowerCase(line.name))),
    joining: Arr.filter(lines, (line) => known.has(Str.toLowerCase(line.name))),
  };
});
