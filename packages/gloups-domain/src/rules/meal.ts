import * as Arr from 'effect/Array';
import { dual, pipe } from 'effect/Function';
import * as Num from 'effect/Number';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { Instant } from './calendar.ts';

/*
 * These shapes are kept for ever in events and state, and hold meals logged
 * under older rules, so they set no limits. Limits belong to what a command
 * accepts.
 */

export const MealType = Schema.Literals(['breakfast', 'lunch', 'dinner', 'snack']);
export type MealType = typeof MealType.Type;

export const MealSource = Schema.Literals(['photo', 'voice', 'text', 'barcode', 'manual']);
export type MealSource = typeof MealSource.Type;

const figures = {
  kcal: Schema.Int,
  proteinG: Schema.Finite,
  carbG: Schema.Finite,
  fatG: Schema.Finite,
  fiberG: Schema.Finite,
  /** Ethanol, the fourth thing that carries calories and no macro explains. */
  alcoholG: Schema.Finite,
};

/**
 * The most a food counts of anything: far more than anyone eats, and little
 * enough that no meal, day or month of such foods is too big to add up. A
 * command accepts no more, and no figure moves past it.
 */
export const MAX_FIGURE = 100_000;

/** How much of a food, and what that much brings. One value, always moved whole. */
export const Portion = Schema.Struct({
  quantity: Schema.Finite,
  unit: Schema.String,
  /** The same portion in grams, null when nothing weighed it. */
  grams: Schema.NullOr(Schema.Finite),
  ...figures,
});
export type Portion = typeof Portion.Type;

type Figures = Omit<Portion, 'quantity' | 'unit' | 'grams'>;

/**
 * What a food might be instead, when a photo cannot settle it. Carries its own
 * values for the same quantity, so swapping never needs the model again.
 */
export const Alternative = Schema.Struct({ name: Schema.String, ...figures });
export type Alternative = typeof Alternative.Type;

/** A food and how much of it: what a favourite keeps, and what is added in one tap. */
export const Serving = Schema.Struct({
  name: Schema.String,
  /** Fat, oil or butter assumed from the cooking rather than seen. */
  hidden: Schema.Boolean,
  portion: Portion,
});
export type Serving = typeof Serving.Type;

/** A food as a meal holds it. */
export const Food = Schema.Struct({
  ...Serving.fields,
  confidence: Schema.Finite,
  alternatives: Schema.Array(Alternative),
});
export type Food = typeof Food.Type;

/** A food on a meal. The day names it, so no two share an id. */
export const Line = Schema.Struct({ id: Schema.String, ...Food.fields });
export type Line = typeof Line.Type;

export const Meal = Schema.Struct({
  id: Schema.String,
  eatenAt: Instant,
  mealType: MealType,
  source: MealSource,
  title: Schema.String,
  /** Null when nothing was estimated: a barcode carries declared values. */
  model: Schema.NullOr(Schema.String),
  /** How wide the plausible range is, as a share of the total: 0 for declared values. */
  spread: Schema.Finite,
  /** What a photo's portions were judged against, so it can be argued with. */
  scale: Schema.NullOr(Schema.String),
  /** Where that reference has been taken since, 1 while it stands unchallenged. */
  scaleFactor: Schema.Finite,
  /** How much of it was eaten, 1 until told otherwise. */
  eatenShare: Schema.Finite,
  /** The key of every photo of it, oldest first. */
  photos: Schema.Array(Schema.String),
  items: Schema.Array(Line),
});
export type Meal = typeof Meal.Type;

/** A food whose values were given rather than guessed: there is nothing to vouch for. */
export function declared(serving: Serving): Food {
  return { ...serving, confidence: 1, alternatives: [] };
}

/**
 * Below this, the model did not know what a food was, only that something was
 * there. Such a line counts at its estimate, like any other, and is flagged
 * until the person settles it: leaving it out made every day read lighter than
 * it was eaten.
 */
export const COUNTED_CONFIDENCE = 0.5;

export const ScaleSize = Schema.Literals(['smaller', 'asIs', 'larger']);
export type ScaleSize = typeof ScaleSize.Type;
export const scaleSizes: Record<ScaleSize, number> = { smaller: 0.72, asIs: 1, larger: 1.42 };

/** What was left on the plate, as what was eaten. */
export const EatenShare = Schema.Literals(['all', 'quarterLeft', 'halfLeft', 'mostLeft']);
export type EatenShare = typeof EatenShare.Type;
export const eatenShares: Record<EatenShare, number> = { all: 1, quarterLeft: 0.75, halfLeft: 0.5, mostLeft: 0.25 };

/** The meal type Gloups assumes before the user changes it. */
export function mealTypeForHour(hour: number): MealType {
  if (hour < 11) return 'breakfast';
  if (hour < 15) return 'lunch';
  if (hour < 18) return 'snack';
  return 'dinner';
}

export interface MealTotals {
  readonly totalKcal: number;
  readonly kcalLow: number;
  readonly kcalHigh: number;
  readonly proteinG: number;
  readonly carbG: number;
  readonly fatG: number;
  readonly fiberG: number;
  readonly alcoholG: number;
}

/** What a meal adds up to at most, for the foods no limit was set on: what the model or the old server gave. */
const MAX_TOTAL = 1e9;

/** A meal is the sum of the lines it can name: totals are read, never stored. */
export function totalsOf(meal: {
  readonly items: readonly { readonly portion: Portion }[];
  readonly spread: number;
}): MealTotals {
  const sum = (pick: (portion: Portion) => number) =>
    Math.min(Num.sumAll(Arr.map(meal.items, (item) => pick(item.portion))), MAX_TOTAL);
  const totalKcal = Math.round(sum((portion) => portion.kcal));
  const spread = Math.round(totalKcal * meal.spread);
  return {
    totalKcal,
    kcalLow: Math.max(0, totalKcal - spread),
    kcalHigh: totalKcal + spread,
    proteinG: Num.round(sum((portion) => portion.proteinG), 1),
    carbG: Num.round(sum((portion) => portion.carbG), 1),
    fatG: Num.round(sum((portion) => portion.fatG), 1),
    fiberG: Num.round(sum((portion) => portion.fiberG), 1),
    alcoholG: Num.round(sum((portion) => portion.alcoholG), 1),
  };
}

const times = (figure: number, factor: number) => Math.min(figure * factor, MAX_FIGURE);

/** The reference was wrong: the figures move, the portion as named does not. */
export const rescaled: {
  (factor: number): (portion: Portion) => Portion;
  (portion: Portion, factor: number): Portion;
} = dual(
  2,
  (portion: Portion, factor: number): Portion => ({
    ...portion,
    kcal: Math.round(times(portion.kcal, factor)),
    proteinG: Num.round(times(portion.proteinG, factor), 1),
    carbG: Num.round(times(portion.carbG, factor), 1),
    fatG: Num.round(times(portion.fatG, factor), 1),
    fiberG: Num.round(times(portion.fiberG, factor), 1),
    alcoholG: Num.round(times(portion.alcoholG, factor), 1),
  }),
);

function gramsTimes(portion: Portion, factor: number): number | null {
  return portion.grams === null ? null : Num.round(times(portion.grams, factor), 1);
}

/** Less of it was eaten: the portion moves with the figures. */
export const served: {
  (factor: number): (portion: Portion) => Portion;
  (portion: Portion, factor: number): Portion;
} = dual(
  2,
  (portion: Portion, factor: number): Portion => ({
    ...rescaled(portion, factor),
    quantity: Num.round(portion.quantity * factor, 1),
    grams: gramsTimes(portion, factor),
  }),
);

/**
 * How many times as much of a portion was eaten: once, when a different unit
 * says it in other words, or when it was a portion of nothing.
 */
export function sizeFactor(input: {
  readonly portion: Portion;
  readonly quantity: number;
  readonly unit: string | undefined;
}): number {
  const { portion, quantity, unit } = input;
  const sameUnit = unit === undefined || unit === portion.unit;
  // Of next to nothing, anything is more times than a number can say.
  return sameUnit && portion.quantity > 0 ? Math.min(quantity / portion.quantity, Number.MAX_VALUE) : 1;
}

/**
 * A different unit says the same portion in other words (30 g of chocolate is
 * 3 squares), so the values stay put; the same unit means more or less of it,
 * and everything scales. A portion of nothing has nothing to scale from.
 */
export const resized: {
  (quantity: number, unit: string | undefined): (portion: Portion) => Portion;
  (portion: Portion, quantity: number, unit: string | undefined): Portion;
} = dual(3, (portion: Portion, quantity: number, unit: string | undefined): Portion => {
  const factor = sizeFactor({ portion, quantity, unit });
  return {
    ...rescaled(portion, factor),
    quantity,
    unit: unit ?? portion.unit,
    grams: gramsTimes(portion, factor),
  };
});

function figuresOf(from: Figures): Figures {
  return {
    kcal: from.kcal,
    proteinG: from.proteinG,
    carbG: from.carbG,
    fatG: from.fatG,
    fiberG: from.fiberG,
    alcoholG: from.alcoholG,
  };
}

/**
 * The line once it is one of its alternatives, or null when it has none of that
 * name. What it was becomes the way back, so the choice stays reversible.
 */
export const swapped: {
  (name: string): (line: Line) => Line | null;
  (line: Line, name: string): Line | null;
} = dual(2, (line: Line, name: string): Line | null =>
  pipe(
    Arr.findFirst(line.alternatives, (one) => one.name === name),
    Option.map((chosen) => ({
      ...line,
      name: chosen.name,
      confidence: 1,
      portion: { ...line.portion, ...figuresOf(chosen) },
      alternatives: [
        ...Arr.filter(line.alternatives, (one) => one.name !== name),
        { name: line.name, ...figuresOf(line.portion) },
      ],
    })),
    Option.getOrNull,
  ),
);

/** What the next estimate is told, in the words of its prompt. */
export const swapCorrection: {
  (is: string): (was: string) => string;
  (was: string, is: string): string;
} = dual(2, (was: string, is: string): string => `Ce qui ressemblait à « ${was} » était en fait « ${is} ».`);

export function removalCorrection(name: string): string {
  return `Il n'y avait pas de « ${name} », ne le compte pas.`;
}

/** The meal as the model wrote it, for the model to correct. */
export function toEstimation(meal: Pick<Meal, 'title' | 'mealType' | 'items'>) {
  return {
    title: meal.title,
    mealType: meal.mealType,
    items: Arr.map(meal.items, ({ name, hidden, confidence, alternatives, portion }) => ({
      name,
      quantity: portion.quantity,
      unit: portion.unit,
      grams: portion.grams ?? 0,
      ciqualCode: null,
      hidden,
      ...figuresOf(portion),
      alternatives: [...alternatives],
      confidence,
    })),
    uncertainty: 0.15,
    notFood: false,
    scale: '',
  };
}

/** A meal as a screen or an agent reads it: its totals worked out, its lines flat. */
export const MealView = Schema.Struct({
  id: Schema.String,
  eatenAt: Instant,
  mealType: MealType,
  source: MealSource,
  title: Schema.String,
  hasPhoto: Schema.Boolean,
  photos: Schema.Array(Schema.String),
  totalKcal: Schema.Int,
  kcalLow: Schema.Int,
  kcalHigh: Schema.Int,
  proteinG: Schema.Finite,
  carbG: Schema.Finite,
  fatG: Schema.Finite,
  fiberG: Schema.Finite,
  alcoholG: Schema.Finite,
  model: Schema.NullOr(Schema.String),
  scale: Schema.NullOr(Schema.String),
  scaleFactor: Schema.Finite,
  eatenShare: Schema.Finite,
  items: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      hidden: Schema.Boolean,
      confidence: Schema.Finite,
      alternatives: Schema.Array(Alternative),
      ...Portion.fields,
    }),
  ),
});
export type MealView = typeof MealView.Type;

export function mealView(meal: Meal): MealView {
  return {
    id: meal.id,
    eatenAt: meal.eatenAt,
    mealType: meal.mealType,
    source: meal.source,
    title: meal.title,
    hasPhoto: meal.photos.length > 0,
    photos: meal.photos,
    ...totalsOf(meal),
    model: meal.model,
    scale: meal.scale,
    scaleFactor: meal.scaleFactor,
    eatenShare: meal.eatenShare,
    items: Arr.map(meal.items, ({ portion, ...line }) => ({ ...line, ...portion })),
  };
}
