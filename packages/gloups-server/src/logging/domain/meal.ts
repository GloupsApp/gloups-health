import {
  dayKey,
  dayWindow,
  itemAlternativeSchema,
  mealTypeForHour,
  type Estimation,
  type FavoriteLine,
  type ItemAlternative,
  type Meal,
  type MealSource,
  type MealStatus,
  type MealType,
  list,
  safeParse,
} from '@gloups/contracts';
import { Array as Arr, Number as Num, Option, String as Str } from 'effect';
import { dual } from 'effect/Function';
import { localHour, localMinuteOfDay } from '../../shared/domain/local-hour';
import { atWallClock } from '../../shared/domain/wall-clock';

/** Enough to see a habit without dragging the whole journal in. */
export const FREQUENT_LOOKBACK = 120;
/** How far back to look for the hour this person keeps for a given meal. */
export const LEARN_FROM = 30;

/** Where a named meal lands when nothing is known about this person's hours. */
const DEFAULT_MINUTES: Record<Exclude<MealType, 'snack'>, number> = {
  breakfast: 8 * 60 + 30,
  lunch: 12 * 60 + 30,
  dinner: 19 * 60 + 30,
};

export interface MacroLine {
  /** Under the counting floor the line is shown but never summed. */
  confidence: number;
  kcal: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  fiberG: number;
  alcoholG: number;
}

export interface FrequentMeal {
  /** The most recent instance, the one a repeat copies. */
  id: string;
  title: string;
  totalKcal: number;
  times: number;
}

/** A line as it is kept. */
export interface StoredLine extends MacroLine {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  grams: number | null;
  hidden: boolean;
  alternatives: unknown;
  photoId: string | null;
  position: number;
}

/** A meal as it is kept. */
export interface StoredMeal {
  id: string;
  eatenAt: Date;
  mealType: string;
  source: string;
  status: string;
  title: string;
  totalKcal: number;
  kcalLow: number;
  kcalHigh: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  fiberG: number;
  alcoholG: number;
  model: string | null;
  scale: string | null;
  scaleFactor: number;
  eatenShare: number;
  items: StoredLine[];
  photos?: { id: string; key: string; position: number; takenAt: Date }[];
}

export function round1(value: number): number {
  return Num.round(value, 1);
}

/** What this person eats again and again, from their recent meals, newest first. */
type RecentMeal = { id: string; title: string; totalKcal: number };

export const frequentMeals: {
  (limit: number): (recent: readonly RecentMeal[]) => FrequentMeal[];
  (recent: readonly RecentMeal[], limit: number): FrequentMeal[];
} = dual(2, (recent: readonly RecentMeal[], limit: number): FrequentMeal[] => {
  const byTitle = new Map<string, FrequentMeal>();
  for (const meal of recent) {
    const key = Str.replace(Str.toLowerCase(meal.title), /[^a-z0-9]+/g, '');
    const seen = byTitle.get(key);
    // Newest first, so the first one carries the id worth repeating.
    if (seen === undefined) {
      byTitle.set(key, { id: meal.id, title: meal.title, totalKcal: meal.totalKcal, times: 1 });
    } else {
      seen.times += 1;
    }
  }

  return Arr.filter([...byTitle.values()], (meal) => meal.times > 1)
    .sort((a, b) => b.times - a.times)
    .slice(0, limit);
});

/**
 * A meal is the sum of the lines it can name. The range keeps the width it
 * had: editing a line changes how much was eaten, not how sure the estimate
 * was.
 */
interface MealTotals {
  totalKcal: number;
  kcalLow: number;
  kcalHigh: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  fiberG: number;
  alcoholG: number;
}

interface MealRange {
  totalKcal: number;
  kcalLow: number;
  kcalHigh: number;
}

export const totalsFor: {
  (all: readonly MacroLine[]): (meal: MealRange) => MealTotals;
  (meal: MealRange, all: readonly MacroLine[]): MealTotals;
} = dual(2, (meal: MealRange, all: readonly MacroLine[]): MealTotals => {
  const sum = (pick: (line: MacroLine) => number) => Arr.reduce(all, 0, (total, line) => total + pick(line));

  const totalKcal = Math.round(sum((line) => line.kcal));
  const ratio = Option.getOrElse(Num.divide(totalKcal, meal.totalKcal), () => 1);

  return {
    totalKcal,
    kcalLow: Math.round(meal.kcalLow * ratio),
    kcalHigh: Math.round(meal.kcalHigh * ratio),
    proteinG: round1(sum((line) => line.proteinG)),
    carbG: round1(sum((line) => line.carbG)),
    fatG: round1(sum((line) => line.fatG)),
    fiberG: round1(sum((line) => line.fiberG)),
    alcoholG: round1(sum((line) => line.alcoholG)),
  };
});

/** The values are declared rather than guessed, so the meal carries no range. */
export function declaredTotals(items: readonly FavoriteLine[]) {
  const totalKcal = Math.round(Arr.reduce(items, 0, (total, item) => total + item.kcal));
  return {
    totalKcal,
    kcalLow: totalKcal,
    kcalHigh: totalKcal,
    proteinG: round1(Arr.reduce(items, 0, (total, item) => total + item.proteinG)),
    carbG: round1(Arr.reduce(items, 0, (total, item) => total + item.carbG)),
    fatG: round1(Arr.reduce(items, 0, (total, item) => total + item.fatG)),
    fiberG: round1(Arr.reduce(items, 0, (total, item) => total + item.fiberG)),
    alcoholG: round1(Arr.reduce(items, 0, (total, item) => total + item.alcoholG)),
  };
}

interface ResizedLine {
  factor: number;
  scaled: {
    quantity: number;
    unit: string;
    grams: number | null;
    kcal: number;
    proteinG: number;
    carbG: number;
    fatG: number;
    fiberG: number;
    alcoholG: number;
  };
}

interface Measured {
  quantity: number;
  unit: string;
  grams: number | null;
  kcal: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  fiberG: number;
  alcoholG: number;
}

/**
 * A different unit says the same portion in other words (30 g of chocolate is
 * 3 squares), so the values stay put; the same unit means more or less of it,
 * and everything scales.
 */
export const resizedLine: {
  (quantity: number, unit: string | undefined): (item: Measured) => ResizedLine;
  (item: Measured, quantity: number, unit: string | undefined): ResizedLine;
} = dual(3, (item: Measured, quantity: number, unit: string | undefined): ResizedLine => {
  const factor = unit !== undefined && unit !== item.unit ? 1 : quantity / item.quantity;
  return {
    factor,
    scaled: {
      quantity,
      unit: unit ?? item.unit,
      grams: item.grams === null ? null : round1(item.grams * factor),
      kcal: Math.round(item.kcal * factor),
      proteinG: round1(item.proteinG * factor),
      carbG: round1(item.carbG * factor),
      fatG: round1(item.fatG * factor),
      fiberG: round1(item.fiberG * factor),
      alcoholG: round1(item.alcoholG * factor),
    },
  };
});

/** The reference was wrong: the figures move, the portion as named does not. */
export const rescaledLine: {
  (factor: number): <T extends Omit<Measured, 'quantity' | 'unit' | 'grams'>>(item: T) => T;
  <T extends Omit<Measured, 'quantity' | 'unit' | 'grams'>>(item: T, factor: number): T;
} = dual(2, <T extends Omit<Measured, 'quantity' | 'unit' | 'grams'>>(item: T, factor: number): T => ({
  ...item,
  kcal: Math.round(item.kcal * factor),
  proteinG: round1(item.proteinG * factor),
  carbG: round1(item.carbG * factor),
  fatG: round1(item.fatG * factor),
  fiberG: round1(item.fiberG * factor),
  alcoholG: round1(item.alcoholG * factor),
}));

/** Less of it was eaten: the portion moves with the figures. */
export const servedLine: {
  (factor: number): <T extends Omit<Measured, 'unit'>>(item: T) => T;
  <T extends Omit<Measured, 'unit'>>(item: T, factor: number): T;
} = dual(2, <T extends Omit<Measured, 'unit'>>(item: T, factor: number): T => ({
  ...rescaledLine(item, factor),
  quantity: round1(item.quantity * factor),
  grams: item.grams === null ? null : round1(item.grams * factor),
}));

/** Written by an older analysis, or by a schema since changed: treat as none. */
export function readAlternatives(value: unknown): ItemAlternative[] {
  const parsed = safeParse(list(itemAlternativeSchema), value);
  return parsed.success ? parsed.data : [];
}

/** The line it replaces becomes the way back, so the choice stays reversible. */
type SwappedLine = Pick<MacroLine, 'kcal' | 'proteinG' | 'carbG' | 'fatG' | 'fiberG' | 'alcoholG'> & { name: string };

export const swappedAlternatives: {
  (alternatives: readonly ItemAlternative[], chosen: string): (item: SwappedLine) => ItemAlternative[];
  (item: SwappedLine, alternatives: readonly ItemAlternative[], chosen: string): ItemAlternative[];
} = dual(3, (item: SwappedLine, alternatives: readonly ItemAlternative[], chosen: string): ItemAlternative[] => {
  const wasHere = {
    name: item.name,
    kcal: item.kcal,
    proteinG: item.proteinG,
    carbG: item.carbG,
    fatG: item.fatG,
    fiberG: item.fiberG,
    alcoholG: item.alcoholG,
  };
  return [...Arr.filter(alternatives, (one) => one.name !== chosen), wasHere];
});

export const swapCorrection: {
  (is: string): (was: string) => string;
  (was: string, is: string): string;
} = dual(2, (was: string, is: string): string => `Ce qui ressemblait à « ${was} » était en fait « ${is} ».`);

export function removalCorrection(name: string): string {
  return `Il n'y avait pas de « ${name} », ne le compte pas.`;
}

interface StoredItem {
  name: string;
  quantity: number;
  unit: string;
  grams: number | null;
  hidden: boolean;
  kcal: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  fiberG: number;
  alcoholG: number;
  alternatives: unknown;
  confidence: number;
  position: number;
}

/** The meal as the model wrote it, for the model to correct. */
export function toEstimation(meal: {
  title: string;
  mealType: string;
  items: readonly StoredItem[];
}): Estimation {
  const items = Arr.map(
    meal.items.slice().sort((a, b) => a.position - b.position),
    (item) => ({
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      grams: item.grams ?? 0,
      ciqualCode: null,
      hidden: item.hidden,
      kcal: item.kcal,
      proteinG: item.proteinG,
      carbG: item.carbG,
      fatG: item.fatG,
      fiberG: item.fiberG,
      alcoholG: item.alcoholG,
      alternatives: readAlternatives(item.alternatives),
      confidence: item.confidence,
    }),
  );

  return {
    title: meal.title,
    mealType: meal.mealType as Estimation['mealType'],
    items,
    uncertainty: 0.15,
    notFood: false,
    scale: '',
  };
}

function median(values: number[]): number {
  const sorted = Arr.sort(values, Num.Order);
  return sorted[Math.floor(sorted.length / 2)];
}

export const dayStartOf: {
  (timeZone: string): (loggedAt: Date) => Date;
  (loggedAt: Date, timeZone: string): Date;
} = dual(2, (loggedAt: Date, timeZone: string): Date => dayWindow(dayKey(loggedAt, timeZone), timeZone).start);

/** The moment of the day on the person's own clock. */
export const mealTypeAt: {
  (timeZone: string): (at: Date) => MealType;
  (at: Date, timeZone: string): MealType;
} = dual(2, (at: Date, timeZone: string): MealType => mealTypeForHour(localHour(at, timeZone)));

/** The clock agrees with the moment, so it was eaten about now. */
export const clockAgrees: {
  (loggedAt: Date, timeZone: string): (mealType: MealType) => boolean;
  (mealType: MealType, loggedAt: Date, timeZone: string): boolean;
} = dual(
  3,
  (mealType: MealType, loggedAt: Date, timeZone: string): boolean => mealTypeAt(loggedAt, timeZone) === mealType,
);

/**
 * The hour this person usually keeps for the meal, or a sensible one. Only
 * ever earlier: nothing gets moved into the future.
 */
export const usualPlace: {
  (loggedAt: Date, before: readonly Date[], timeZone: string): (mealType: Exclude<MealType, 'snack'>) => Date;
  (mealType: Exclude<MealType, 'snack'>, loggedAt: Date, before: readonly Date[], timeZone: string): Date;
} = dual(
  4,
  (mealType: Exclude<MealType, 'snack'>, loggedAt: Date, before: readonly Date[], timeZone: string): Date => {
    const minutes =
      before.length >= 3
        ? median(Arr.map(before, (eatenAt) => localMinuteOfDay(eatenAt, timeZone)))
        : DEFAULT_MINUTES[mealType];

    const placed = atWallClock(dayKey(loggedAt, timeZone), minutes, timeZone);
    return placed < loggedAt ? placed : loggedAt;
  },
);

export function toDomainMeal(meal: StoredMeal): Meal {
  return {
    id: meal.id,
    eatenAt: meal.eatenAt,
    mealType: meal.mealType as MealType,
    source: meal.source as MealSource,
    status: meal.status as MealStatus,
    title: meal.title,
    hasPhoto: (meal.photos ?? []).length > 0,
    photos: Arr.map(
      (meal.photos ?? []).slice().sort((a, b) => a.position - b.position),
      (photo) => ({ id: photo.id, takenAt: photo.takenAt }),
    ),
    totalKcal: meal.totalKcal,
    kcalLow: meal.kcalLow,
    kcalHigh: meal.kcalHigh,
    proteinG: meal.proteinG,
    carbG: meal.carbG,
    fatG: meal.fatG,
    fiberG: meal.fiberG,
    alcoholG: meal.alcoholG,
    model: meal.model,
    scale: meal.scale,
    scaleFactor: meal.scaleFactor,
    eatenShare: meal.eatenShare,
    items: Arr.map(
      meal.items.slice().sort((a, b) => a.position - b.position),
      (item) => ({
        id: item.id,
        name: item.name,
        quantity: item.quantity,
        unit: item.unit,
        grams: item.grams,
        hidden: item.hidden,
        kcal: item.kcal,
        proteinG: item.proteinG,
        carbG: item.carbG,
        fatG: item.fatG,
        fiberG: item.fiberG,
        alcoholG: item.alcoholG,
        alternatives: readAlternatives(item.alternatives),
        confidence: item.confidence,
        photoId: item.photoId,
      }),
    ),
  };
}
