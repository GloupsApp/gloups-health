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
import { localHour, localMinuteOfDay } from '../../shared/domain/local-hour';

/** Enough to see a habit without dragging the whole journal in. */
export const FREQUENT_LOOKBACK = 120;
/** How far back to look for the hour this person keeps for a given meal. */
export const LEARN_FROM = 30;

/** Where a named meal lands when nothing is known about this person's hours. */
const DEFAULT_MINUTES: Record<string, number> = {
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
  return Math.round(value * 10) / 10;
}

/** What this person eats again and again, from their recent meals, newest first. */
export function frequentMeals(
  recent: readonly { id: string; title: string; totalKcal: number }[],
  limit: number,
): FrequentMeal[] {
  const byTitle = new Map<string, FrequentMeal>();
  for (const meal of recent) {
    const key = meal.title.toLowerCase().replace(/[^a-z0-9]+/g, '');
    const seen = byTitle.get(key);
    // Newest first, so the first one carries the id worth repeating.
    if (seen === undefined) {
      byTitle.set(key, { id: meal.id, title: meal.title, totalKcal: meal.totalKcal, times: 1 });
    } else {
      seen.times += 1;
    }
  }

  return [...byTitle.values()]
    .filter((meal) => meal.times > 1)
    .sort((a, b) => b.times - a.times)
    .slice(0, limit);
}

/**
 * A meal is the sum of the lines it can name. The range keeps the width it
 * had: editing a line changes how much was eaten, not how sure the estimate
 * was.
 */
export function totalsFor(
  meal: { totalKcal: number; kcalLow: number; kcalHigh: number },
  all: readonly MacroLine[],
): {
  totalKcal: number;
  kcalLow: number;
  kcalHigh: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  fiberG: number;
  alcoholG: number;
} {
  const sum = (pick: (line: MacroLine) => number) => all.reduce((total, line) => total + pick(line), 0);

  const totalKcal = Math.round(sum((line) => line.kcal));
  const ratio = meal.totalKcal === 0 ? 1 : totalKcal / meal.totalKcal;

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
}

/** The values are declared rather than guessed, so the meal carries no range. */
export function declaredTotals(items: readonly FavoriteLine[]) {
  const totalKcal = Math.round(items.reduce((total, item) => total + item.kcal, 0));
  return {
    totalKcal,
    kcalLow: totalKcal,
    kcalHigh: totalKcal,
    proteinG: round1(items.reduce((total, item) => total + item.proteinG, 0)),
    carbG: round1(items.reduce((total, item) => total + item.carbG, 0)),
    fatG: round1(items.reduce((total, item) => total + item.fatG, 0)),
    fiberG: round1(items.reduce((total, item) => total + item.fiberG, 0)),
    alcoholG: round1(items.reduce((total, item) => total + item.alcoholG, 0)),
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
export function resizedLine(item: Measured, quantity: number, unit: string | undefined) {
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
}

/** The reference was wrong: the figures move, the portion as named does not. */
export function rescaledLine<T extends Omit<Measured, 'quantity' | 'unit' | 'grams'>>(item: T, factor: number): T {
  return {
    ...item,
    kcal: Math.round(item.kcal * factor),
    proteinG: round1(item.proteinG * factor),
    carbG: round1(item.carbG * factor),
    fatG: round1(item.fatG * factor),
    fiberG: round1(item.fiberG * factor),
    alcoholG: round1(item.alcoholG * factor),
  };
}

/** Less of it was eaten: the portion moves with the figures. */
export function servedLine<T extends Omit<Measured, 'unit'>>(item: T, factor: number): T {
  return {
    ...rescaledLine(item, factor),
    quantity: round1(item.quantity * factor),
    grams: item.grams === null ? null : round1(item.grams * factor),
  };
}

/** Written by an older analysis, or by a schema since changed: treat as none. */
export function readAlternatives(value: unknown): ItemAlternative[] {
  const parsed = safeParse(list(itemAlternativeSchema), value);
  return parsed.success ? parsed.data : [];
}

/** The line it replaces becomes the way back, so the choice stays reversible. */
export function swappedAlternatives(
  item: Pick<MacroLine, 'kcal' | 'proteinG' | 'carbG' | 'fatG' | 'fiberG' | 'alcoholG'> & { name: string },
  alternatives: readonly ItemAlternative[],
  chosen: string,
): ItemAlternative[] {
  const wasHere = {
    name: item.name,
    kcal: item.kcal,
    proteinG: item.proteinG,
    carbG: item.carbG,
    fatG: item.fatG,
    fiberG: item.fiberG,
    alcoholG: item.alcoholG,
  };
  return [...alternatives.filter((one) => one.name !== chosen), wasHere];
}

export function swapCorrection(was: string, is: string): string {
  return `Ce qui ressemblait à « ${was} » était en fait « ${is} ».`;
}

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
  const items = meal.items
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((item) => ({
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
    }));

  return {
    title: meal.title,
    mealType: meal.mealType.toLowerCase() as Estimation['mealType'],
    items,
    uncertainty: 0.15,
    notFood: false,
    scale: '',
  };
}

function atMinutes(day: Date, minutes: number, timeZone: string): Date {
  const { start } = dayWindow(dayKey(day, timeZone), timeZone);
  return new Date(start.getTime() + minutes * 60_000);
}

function median(values: number[]): number {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

export function dayStartOf(loggedAt: Date, timeZone: string): Date {
  return atMinutes(loggedAt, 0, timeZone);
}

/** The moment of the day on the person's own clock. */
export function mealTypeAt(at: Date, timeZone: string): MealType {
  return mealTypeForHour(localHour(at, timeZone));
}

/** The clock agrees with the moment, so it was eaten about now. */
export function clockAgrees(mealType: MealType, loggedAt: Date, timeZone: string): boolean {
  return mealTypeAt(loggedAt, timeZone) === mealType;
}

/**
 * The hour this person usually keeps for the meal, or a sensible one. Only
 * ever earlier: nothing gets moved into the future.
 */
export function usualPlace(
  mealType: MealType,
  loggedAt: Date,
  before: readonly Date[],
  timeZone: string,
): Date {
  const minutes =
    before.length >= 3
      ? median(before.map((eatenAt) => localMinuteOfDay(eatenAt, timeZone)))
      : DEFAULT_MINUTES[mealType];

  const placed = atMinutes(loggedAt, minutes, timeZone);
  return placed < loggedAt ? placed : loggedAt;
}

export function toDomainMeal(meal: StoredMeal): Meal {
  return {
    id: meal.id,
    eatenAt: meal.eatenAt,
    mealType: meal.mealType.toLowerCase() as MealType,
    source: meal.source.toLowerCase() as MealSource,
    status: meal.status.toLowerCase() as MealStatus,
    title: meal.title,
    hasPhoto: (meal.photos ?? []).length > 0,
    photos: (meal.photos ?? [])
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((photo) => ({ id: photo.id, takenAt: photo.takenAt })),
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
    items: meal.items
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((item) => ({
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
      })),
  };
}
