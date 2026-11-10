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
import { Schema } from 'effect';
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

export function momentTargets(
  slots: readonly BatchSlot[],
  cookDate: string,
  budget: DayBudget,
  skipped: MealType[],
): BatchMomentTarget[] {
  const cooked = Date.parse(`${cookDate}T00:00:00Z`);
  return MOMENTS.map((mealType) => {
    const own = slots.filter((slot) => slot.mealType === mealType);
    // A box is the size of the same meal cooked on the day: its part of an ordinary day.
    const base = budget.baseBudgetKcal;
    const kcal = mealTargetKcal({ mealType, budgetKcal: base, remainingKcal: base, settled: [], skipped });
    const part = kcal / base;
    return {
      mealType,
      boxes: own.length,
      fridgeBoxes: own.filter(
        (slot) => (Date.parse(`${slot.date}T00:00:00Z`) - cooked) / DAY_MS <= FRIDGE_DAYS,
      ).length,
      dishes: dishesFor(mealType, own.length),
      kcalPerBox: kcal,
      proteinPerBox: Math.round(budget.proteinG * part),
      carbPerBox: Math.round(budget.carbG * part),
      fatPerBox: Math.round(budget.fatG * part),
      fiberPerBox: Math.round(budget.fiberG * part),
    };
  }).filter((moment) => moment.boxes > 0);
}

export function sessionMinutes(moments: readonly BatchMomentTarget[], inBox: boolean): number {
  const dishes = moments.reduce((total, moment) => total + moment.dishes, 0);
  return Math.min(MAX_MINUTES, MINUTES_AROUND + dishes * (inBox ? MINUTES_PER_DISH_IN_BOX : MINUTES_PER_DISH));
}

/** A step pointing past the dishes would name one that does not exist. */
export function withoutStraySteps(answer: BatchAnswer): BatchAnswer {
  return {
    ...answer,
    steps: answer.steps.filter((one) => one.recipe === null || one.recipe < answer.recipes.length),
  };
}

/** The dishes a line goes into, as the list shows them under its name. */
export function usedFor(batch: Batch, recipes: number[]): string | null {
  const titles = [...new Set(recipes)]
    .map((index) => batch.recipes[index]?.title)
    .filter((title): title is string => title !== undefined)
    // "Chili sin carne, riz" reads as "Chili sin carne" once it is a tag.
    .map((title) => title.split(',')[0].trim());
  return titles.length === 0 ? null : titles.join(', ');
}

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
  const finish = recipe.finish === null ? '' : ` ${words.finish}: ${recipe.finish.replace(/\.$/, '')}.`;
  return `${words[storage]} ${recipe.reheat.replace(/\.$/, '')}.${finish}`;
}

/**
 * The plan with one dish written anew: its steps take the old dish's place in
 * the thread, and its shopping joins the list. A line the old dish shared with
 * another keeps its quantity, which may leave a little extra in the basket.
 */
export function replaceDish(plan: BatchAnswer, index: number, dish: BatchAnswer): BatchAnswer {
  const old = plan.recipes[index];
  const recipes = plan.recipes.map((recipe, at) =>
    at === index ? { ...dish.recipes[0], mealType: old.mealType, portions: old.portions } : recipe,
  );

  const kept = plan.steps.filter((step) => step.recipe !== index);
  const first = plan.steps.findIndex((step) => step.recipe === index);
  // No step of its own before: the new ones go ahead of the boxing, which comes last.
  const at = first === -1 ? Math.max(0, kept.length - 1) : first;
  const own = dish.steps.map((step) => ({ ...step, recipe: index }));
  const steps = [...kept.slice(0, at), ...own, ...kept.slice(at)];

  const shopping = plan.shopping
    .filter((line) => line.recipes.length === 0 || line.recipes.some((one) => one !== index))
    .map((line) => ({ ...line, recipes: line.recipes.filter((one) => one !== index) }));
  for (const line of dish.shopping) {
    const same = shopping.find((one) => one.name.toLowerCase() === line.name.toLowerCase());
    if (same === undefined) {
      shopping.push({ ...line, recipes: [index] });
      continue;
    }
    same.recipes.push(index);
    same.quantity = [same.quantity, line.quantity].filter((part) => part !== null).join(' + ') || null;
  }

  return { recipes, steps, shopping };
}

/** What a box puts in its slot. What the slot already says of the dish stays. */
export function boxContent(
  batch: Batch,
  box: Batch['boxes'][number],
  language: Language,
): Omit<SlotContent, 'description' | 'steps'> {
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
}

/**
 * What the session adds to the list, and what is already waiting there and
 * joins it rather than being bought twice. The pantry stays out of both.
 */
export function sessionShopping(
  batch: Batch,
  waiting: readonly string[],
  pantry: Parameters<typeof inPantry>[1],
): { readonly fresh: BatchLine[]; readonly joining: BatchLine[] } {
  const known = new Set(waiting.map((name) => name.toLowerCase()));
  const lines = batch.shopping
    .filter((line) => !inPantry(line.name, pantry))
    .map((line) => ({
      name: line.name,
      quantity: line.quantity,
      alternative: line.alternative,
      usedFor: usedFor(batch, line.recipes),
    }));
  return {
    fresh: lines.filter((line) => !known.has(line.name.toLowerCase())),
    joining: lines.filter((line) => known.has(line.name.toLowerCase())),
  };
}
