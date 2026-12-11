import { dual } from 'effect/Function';
import * as Num from 'effect/Number';
import * as Str from 'effect/String';

/**
 * Units a person counts instead of weighing. They step one at a time and take
 * a plural; grams and millilitres do neither.
 */
const PLURALS: Record<string, string> = {
  carreau: 'carreaux',
  tranche: 'tranches',
  part: 'parts',
  pièce: 'pièces',
  bol: 'bols',
  assiette: 'assiettes',
  verre: 'verres',
  poignée: 'poignées',
  boule: 'boules',
  cuillère: 'cuillères',
};

/** Counted like the rest, but written the same whatever the number. */
const SPOONS = ['c. à s.', 'c. à c.'];

/** Offered when re-expressing a portion, commonest first. */
export const PICKABLE_UNITS = [
  'g',
  'ml',
  'c. à s.',
  'c. à c.',
  'carreau',
  'tranche',
  'part',
  'pièce',
  'bol',
  'assiette',
  'verre',
];

/**
 * The same portion said in another unit. Changing the unit says the plate
 * differently, it never changes what is on it: switching a piece to grams must
 * put its weight there, not the number one.
 */
export const quantityInUnit: {
  (nextUnit: string): (portion: { quantity: number; unit: string; grams: number | null }) => number;
  (portion: { quantity: number; unit: string; grams: number | null }, nextUnit: string): number;
} = dual(2, (portion: { quantity: number; unit: string; grams: number | null }, nextUnit: string): number => {
  if (nextUnit === portion.unit) return portion.quantity;

  const weight = nextUnit === 'g' || nextUnit === 'ml';
  const wasWeight = portion.unit === 'g' || portion.unit === 'ml';

  // Towards a weight, the weight is known; away from one, the whole portion
  // becomes one of whatever it is now called.
  if (weight) return portion.grams !== null && portion.grams > 0 ? portion.grams : portion.quantity;
  if (wasWeight) return 1;
  return portion.quantity;
});

export function isCountedUnit(unit: string): boolean {
  return PLURALS[unit] !== undefined || SPOONS.includes(unit);
}

/**
 * A counted thing moves by halves below one, never under a half, and by whole
 * ones above; a weight moves to the next round figure either way.
 */
export const quantityStep: {
  (unit: string, direction: 1 | -1): (quantity: number) => number;
  (quantity: number, unit: string, direction: 1 | -1): number;
} = dual(3, (quantity: number, unit: string, direction: 1 | -1): number => {
  if (isCountedUnit(unit)) {
    if (direction === 1) return quantity < 1 ? Math.floor(quantity * 2) / 2 + 0.5 : Math.floor(quantity) + 1;
    return quantity <= 1 ? Math.max(0.5, Math.ceil(quantity * 2) / 2 - 0.5) : Math.ceil(quantity) - 1;
  }

  const grain = quantity >= 200 ? 25 : quantity >= 50 ? 10 : quantity >= 10 ? 5 : 1;
  return direction === 1
    ? Math.floor(quantity / grain) * grain + grain
    : Math.max(grain, Math.ceil(quantity / grain) * grain - grain);
});

/** The languages a unit can be shown in. The data keeps the French codes. */
export type UnitLanguage = 'en' | 'fr';

/**
 * The codes in English, singular then plural. Spoons are abbreviated as an
 * English cook writes them; grams and millilitres read the same in both.
 */
const ENGLISH: Record<string, [string, string]> = {
  'c. à s.': ['tbsp', 'tbsp'],
  'c. à c.': ['tsp', 'tsp'],
  carreau: ['square', 'squares'],
  tranche: ['slice', 'slices'],
  part: ['serving', 'servings'],
  pièce: ['piece', 'pieces'],
  bol: ['bowl', 'bowls'],
  assiette: ['plate', 'plates'],
  verre: ['glass', 'glasses'],
  poignée: ['handful', 'handfuls'],
  boule: ['scoop', 'scoops'],
  cuillère: ['spoon', 'spoons'],
};

/**
 * How a unit code reads for this many of it. French keeps the singular below
 * two, so 1,5 tranche; English takes the plural for anything but one, so 1.5
 * slices. An unknown code is shown as it came.
 */
export const unitLabel: {
  (quantity: number, language?: UnitLanguage): (unit: string) => string;
  (unit: string, quantity: number, language?: UnitLanguage): string;
} = dual(
  (args) => typeof args[0] === 'string',
  (unit: string, quantity: number, language: UnitLanguage = 'fr'): string => {
    if (language === 'en') {
      const english = ENGLISH[unit];
      if (english === undefined) return unit;
      return quantity === 1 ? english[0] : english[1];
    }
    const plural = PLURALS[unit];
    return plural !== undefined && quantity >= 2 ? plural : unit;
  },
);

/**
 * The unit on its own, as a picker or a field's suffix names it: "slice",
 * "tranche". The language is optional and a string like the unit, so no
 * pipeable form could tell the two apart: the rest parameter keeps the call
 * as it is.
 */
export function unitName(unit: string, ...[language = 'fr']: [language?: UnitLanguage]): string {
  return unitLabel(unit, 1, language);
}

/**
 * The portion as it was counted, with its weight beside it when the unit is
 * not already a weight: "2 pièces, 120 g". A person counts in pieces and eats
 * in grams, and only one of the two can be checked against a packet.
 */
export const formatPortion: {
  (unit: string, grams: number | null, language?: UnitLanguage): (quantity: number) => string;
  (quantity: number, unit: string, grams: number | null, language?: UnitLanguage): string;
} = dual(
  (args) => typeof args[0] === 'number',
  (quantity: number, unit: string, grams: number | null, language: UnitLanguage = 'fr'): string => {
    const said = formatQuantity(quantity, unit, language);
    if (grams === null || grams <= 0) return said;

    const weighed = `${Math.round(grams)} g`;
    return said === weighed || unit === 'g' || unit === 'ml' ? said : `${said}, ${weighed}`;
  },
);

export const formatQuantity: {
  (unit: string, language?: UnitLanguage): (quantity: number) => string;
  (quantity: number, unit: string, language?: UnitLanguage): string;
} = dual(
  (args) => typeof args[0] === 'number',
  (quantity: number, unit: string, language: UnitLanguage = 'fr'): string => {
    const rounded = Num.round(quantity, 1);
    const number = Number.isInteger(rounded)
      ? String(rounded)
      : language === 'fr'
        ? Str.replace(rounded.toFixed(1), '.', ',')
        : rounded.toFixed(1);

    return `${number} ${unitLabel(unit, rounded, language)}`;
  },
);
