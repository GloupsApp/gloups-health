import * as Arr from 'effect/Array';
import { dual, pipe } from 'effect/Function';
import * as Option from 'effect/Option';
import * as Str from 'effect/String';

import { inPantry } from './aisle.ts';
import { DAY_MS, daysBetween } from './calendar.ts';
import type { Appliance } from './kitchen.ts';
import type { Language } from './language.ts';
import type { MealType } from './meal.ts';
import { type Ingredient, mealTargetKcal, type Plan, planOf } from './planned.ts';

/** Food kept cold at 0-4°C holds three days (ANSES); past that, a box goes to the freezer. */
export const FRIDGE_DAYS = 3;
/** A proposal older than this is not waiting for anyone any more. */
export const DRAFT_MS = 2 * 60 * 60 * 1000;
/** A session stays current for the week after it is cooked. */
export const CURRENT_MS = 7 * DAY_MS;

/** Half an hour a dish, as they cook side by side, plus the setting up and the boxing. */
const MINUTES_PER_DISH = 30;
/** Cooked in the box on the day, a dish only needs cutting and filling. */
const MINUTES_PER_DISH_IN_BOX = 15;
const MINUTES_AROUND = 30;
const MAX_MINUTES = 180;

/** The moments a session fills: a snack box is the dessert. */
export type BatchMoment = Exclude<MealType, 'breakfast'>;
const MOMENTS: readonly BatchMoment[] = ['lunch', 'dinner', 'snack'];

/** One dish cooked in quantity, then split into boxes of equal portions. */
export interface BatchRecipe {
  readonly title: string;
  /** One line on what makes it good to eat; empty on sessions composed before it was asked for. */
  readonly why: string;
  /**
   * The only moment its boxes fill, so each box is sized for that meal. Null on
   * sessions composed before dishes had one: they fill lunches and dinners alike.
   */
  readonly mealType: BatchMoment | null;
  readonly portions: number;
  /** Per portion, which is per box. */
  readonly totalKcal: number;
  readonly proteinG: number;
  readonly carbG: number;
  readonly fatG: number;
  readonly fiberG: number;
  readonly appliances: readonly Appliance[];
  /** Whether a box of it survives the freezer. */
  readonly freezes: boolean;
  /** How to bring a box back to the table: "3 min au micro-ondes, couvercle entrouvert". */
  readonly reheat: string;
  /** Added on the day rather than in the box, or null: "la feta au moment de manger". */
  readonly finish: string | null;
}

/**
 * One line of the session, across all recipes. A passive step runs on its own
 * (the oven, a simmer) and is where the next active steps slot in.
 */
export interface BatchStep {
  readonly text: string;
  readonly minutes: number;
  readonly appliance: Appliance | null;
  readonly passive: boolean;
  /** Index into the recipes, or null for work shared by several. */
  readonly recipe: number | null;
}

/** A line of the session's shopping, with the dishes it goes into, as indices into the recipes. */
export interface BatchIngredient extends Ingredient {
  readonly recipes: readonly number[];
}

/** What the model writes; the boxes are dealt out afterwards. */
export interface BatchPlan {
  readonly recipes: readonly BatchRecipe[];
  readonly steps: readonly BatchStep[];
  /** Every recipe's ingredients merged into one list, for all the portions. */
  readonly shopping: readonly BatchIngredient[];
}

export interface BatchSlot {
  readonly date: string;
  readonly mealType: MealType;
}

export interface BatchBox extends BatchSlot {
  readonly recipe: number;
  readonly storage: 'fridge' | 'freezer';
}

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

const EATEN_ORDER: Record<MealType, number> = { breakfast: 0, lunch: 1, snack: 2, dinner: 3 };

/**
 * Deals the boxes out over the slots, in time order: each dish only fills the
 * moment it was written for, the same moment on consecutive days gets a
 * different dish where the portions allow it, and a box eaten more than
 * FRIDGE_DAYS after the session goes to the freezer, or is not made at all
 * when its dish does not freeze.
 */
export function dealBoxes(input: {
  readonly recipes: readonly Pick<BatchRecipe, 'mealType' | 'portions' | 'freezes'>[];
  readonly slots: readonly BatchSlot[];
  readonly cookDate: string;
}): BatchBox[] {
  const dishes = Arr.map(input.recipes, (recipe, index) => ({ ...recipe, index, left: recipe.portions }));
  const sorted = [...input.slots].sort(
    (a, b) => Str.localeCompare(a.date, b.date) || EATEN_ORDER[a.mealType] - EATEN_ORDER[b.mealType],
  );

  const boxes: BatchBox[] = [];
  const previous = new Map<MealType, number>();
  for (const slot of sorted) {
    // Nothing cooked yet to put in it.
    if (slot.date < input.cookDate) continue;
    const late = daysBetween(input.cookDate, slot.date) > FRIDGE_DAYS;
    const open = Arr.filter(
      dishes,
      (dish) =>
        dish.left > 0 &&
        (!late || dish.freezes) &&
        (dish.mealType === null ? slot.mealType !== 'snack' : dish.mealType === slot.mealType),
    );
    const fresh = Arr.filter(open, (dish) => dish.index !== previous.get(slot.mealType));
    const pool = fresh.length > 0 ? fresh : open;
    if (!Arr.isArrayNonEmpty(pool)) continue;
    // The dish with the most boxes left, other than the same moment's last one when possible.
    const pick = Arr.reduce(pool, pool[0], (best, dish) => (dish.left > best.left ? dish : best));
    pick.left -= 1;
    previous.set(slot.mealType, pick.index);
    boxes.push({
      date: slot.date,
      mealType: slot.mealType,
      recipe: pick.index,
      storage: late ? 'freezer' : 'fridge',
    });
  }
  return boxes;
}

export interface BatchMomentTarget {
  readonly mealType: BatchMoment;
  readonly boxes: number;
  readonly fridgeBoxes: number;
  readonly dishes: number;
  readonly kcalPerBox: number;
  readonly proteinPerBox: number;
  readonly carbPerBox: number;
  readonly fatPerBox: number;
  readonly fiberPerBox: number;
}

/** An ordinary day's budget, which a box takes its part of. */
export interface DayBudget {
  readonly baseKcal: number;
  readonly proteinG: number;
  readonly carbG: number;
  readonly fatG: number;
  readonly fiberG: number;
}

/** What each moment of a session asks of its boxes, moments without a box left out. */
export function momentTargets(input: {
  readonly slots: readonly BatchSlot[];
  readonly cookDate: string;
  readonly budget: DayBudget;
  /** The moments the person usually goes without. */
  readonly skipped: readonly MealType[];
}): BatchMomentTarget[] {
  const { budget, skipped } = input;
  const moments = Arr.map(MOMENTS, (mealType) => {
    const own = Arr.filter(input.slots, (slot) => slot.mealType === mealType);
    // A box is the size of the same meal cooked on the day: its part of an ordinary day.
    const base = budget.baseKcal;
    const kcal = mealTargetKcal({ mealType, budgetKcal: base, remainingKcal: base, settled: [], skipped });
    const part = kcal / base;
    return {
      mealType,
      boxes: own.length,
      fridgeBoxes: Arr.filter(own, (slot) => daysBetween(input.cookDate, slot.date) <= FRIDGE_DAYS).length,
      dishes: dishesFor(mealType, own.length),
      kcalPerBox: kcal,
      proteinPerBox: Math.round(budget.proteinG * part),
      carbPerBox: Math.round(budget.carbG * part),
      fatPerBox: Math.round(budget.fatG * part),
      fiberPerBox: Math.round(budget.fiberG * part),
    };
  });
  return Arr.filter(moments, (moment) => moment.boxes > 0);
}

/** How long a session may last, all steps included. */
export const sessionMinutes: {
  (inBox: boolean): (moments: readonly Pick<BatchMomentTarget, 'dishes'>[]) => number;
  (moments: readonly Pick<BatchMomentTarget, 'dishes'>[], inBox: boolean): number;
} = dual(2, (moments: readonly Pick<BatchMomentTarget, 'dishes'>[], inBox: boolean): number => {
  const dishes = Arr.reduce(moments, 0, (total, moment) => total + moment.dishes);
  return Math.min(MAX_MINUTES, MINUTES_AROUND + dishes * (inBox ? MINUTES_PER_DISH_IN_BOX : MINUTES_PER_DISH));
});

/** A step pointing past the dishes would name one that does not exist. */
export function withoutStraySteps(plan: BatchPlan): BatchPlan {
  return {
    ...plan,
    steps: Arr.filter(plan.steps, (one) => one.recipe === null || one.recipe < plan.recipes.length),
  };
}

/** The dishes a line goes into, as the list shows them under its name. */
export const usedFor: {
  (line: readonly number[]): (recipes: BatchPlan['recipes']) => string | null;
  (recipes: BatchPlan['recipes'], line: readonly number[]): string | null;
} = dual(2, (recipes: BatchPlan['recipes'], line: readonly number[]): string | null => {
  const titles = Arr.flatMap([...new Set(line)], (index) => {
    const recipe = recipes[index];
    // "Chili sin carne, riz" reads as "Chili sin carne" once it is a tag.
    return recipe === undefined ? [] : [Str.trim(Str.replace(recipe.title, /,.*/s, ''))];
  });
  return titles.length === 0 ? null : Arr.join(titles, ', ');
});

const BOX_WORDS: Record<Language, { readonly freezer: string; readonly fridge: string; readonly finish: string }> = {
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
 * What a box puts in its slot. The note says on its lid where it waits and how
 * it comes back. The app shows it as it is, so it is in the person's language.
 */
export function boxPlan(input: {
  readonly batchId: string;
  readonly recipe: BatchRecipe;
  readonly storage: BatchBox['storage'];
  readonly language: Language;
}): Plan {
  const { recipe } = input;
  const words = BOX_WORDS[input.language];
  const sentence = (text: string) => `${Str.replace(text, /\.$/, '')}.`;
  const finish = recipe.finish === null ? '' : ` ${words.finish}: ${sentence(recipe.finish)}`;
  // The ingredients are bought once for the session, not once per box.
  return planOf({
    title: recipe.title,
    totalKcal: recipe.totalKcal,
    proteinG: recipe.proteinG,
    carbG: recipe.carbG,
    fatG: recipe.fatG,
    fiberG: recipe.fiberG,
    batchId: input.batchId,
    note: `${words[input.storage]} ${sentence(recipe.reheat)}${finish}`,
  });
}

/**
 * The plan with one dish written anew: its steps take the old dish's place in
 * the thread, and its shopping joins the list. A line the old dish shared with
 * another keeps its quantity, which may leave a little extra in the basket.
 * Null when there is no such dish, or nothing to put in its place.
 */
export function replaceDish(input: {
  readonly plan: BatchPlan;
  readonly index: number;
  /** A plan of one dish. */
  readonly dish: BatchPlan;
}): BatchPlan | null {
  const { plan, index, dish } = input;
  const old = plan.recipes[index];
  const [written] = dish.recipes;
  if (old === undefined || written === undefined) return null;

  const recipes = Arr.map(plan.recipes, (recipe, at) =>
    at === index ? { ...written, mealType: old.mealType, portions: old.portions } : recipe,
  );

  const kept = Arr.filter(plan.steps, (step) => step.recipe !== index);
  // No step of its own before: the new ones go ahead of the boxing, which comes last.
  const at = Option.getOrElse(
    Arr.findFirstIndex(plan.steps, (step) => step.recipe === index),
    () => Math.max(0, kept.length - 1),
  );
  const own = Arr.map(dish.steps, (step) => ({ ...step, recipe: index }));
  const steps = [...kept.slice(0, at), ...own, ...kept.slice(at)];

  const shopping: BatchIngredient[] = pipe(
    plan.shopping,
    Arr.filter((line) => line.recipes.length === 0 || Arr.some(line.recipes, (one) => one !== index)),
    Arr.map((line) => ({ ...line, recipes: Arr.filter(line.recipes, (one) => one !== index) })),
  );
  for (const line of dish.shopping) {
    const name = Str.toLowerCase(line.name);
    const place = Arr.map(shopping, (one) => Str.toLowerCase(one.name)).indexOf(name);
    const same = shopping[place];
    if (same === undefined) {
      shopping.push({ ...line, recipes: [index] });
      continue;
    }
    const quantities = Arr.filter([same.quantity ?? '', line.quantity ?? ''], Str.isNonEmpty);
    shopping[place] = {
      ...same,
      recipes: [...same.recipes, index],
      quantity: quantities.length === 0 ? null : Arr.join(quantities, ' + '),
    };
  }

  return { recipes, steps, shopping };
}

export interface BatchLine extends Ingredient {
  readonly usedFor: string | null;
}

/**
 * What the session adds to the list, and what is already waiting there and
 * joins it rather than being bought twice. The pantry stays out of both.
 */
export function sessionShopping(input: {
  readonly plan: Pick<BatchPlan, 'recipes' | 'shopping'>;
  /** The names already on the list. */
  readonly waiting: readonly string[];
  readonly pantry: readonly string[];
}): { readonly fresh: BatchLine[]; readonly joining: BatchLine[] } {
  const known = new Set(Arr.map(input.waiting, Str.toLowerCase));
  const lines = pipe(
    input.plan.shopping,
    Arr.filter((line) => !inPantry(line.name, input.pantry)),
    Arr.map((line) => ({
      name: line.name,
      quantity: line.quantity,
      alternative: line.alternative,
      usedFor: usedFor(input.plan.recipes, line.recipes),
    })),
  );
  return {
    fresh: Arr.filter(lines, (line) => !known.has(Str.toLowerCase(line.name))),
    joining: Arr.filter(lines, (line) => known.has(Str.toLowerCase(line.name))),
  };
}
