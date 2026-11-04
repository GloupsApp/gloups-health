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
export function quantityInUnit(
  portion: { quantity: number; unit: string; grams: number | null },
  nextUnit: string,
): number {
  if (nextUnit === portion.unit) return portion.quantity;

  const weight = nextUnit === 'g' || nextUnit === 'ml';
  const wasWeight = portion.unit === 'g' || portion.unit === 'ml';

  // Towards a weight, the weight is known; away from one, the whole portion
  // becomes one of whatever it is now called.
  if (weight) return portion.grams !== null && portion.grams > 0 ? portion.grams : portion.quantity;
  if (wasWeight) return 1;
  return portion.quantity;
}

export function isCountedUnit(unit: string): boolean {
  return PLURALS[unit] !== undefined || SPOONS.includes(unit);
}

/**
 * A counted thing moves by halves below one, never under a half, and by whole
 * ones above; a weight moves to the next round figure either way.
 */
export function quantityStep(quantity: number, unit: string, direction: 1 | -1): number {
  if (isCountedUnit(unit)) {
    if (direction === 1) return quantity < 1 ? Math.floor(quantity * 2) / 2 + 0.5 : Math.floor(quantity) + 1;
    return quantity <= 1 ? Math.max(0.5, Math.ceil(quantity * 2) / 2 - 0.5) : Math.ceil(quantity) - 1;
  }

  const grain = quantity >= 200 ? 25 : quantity >= 50 ? 10 : quantity >= 10 ? 5 : 1;
  return direction === 1
    ? Math.floor(quantity / grain) * grain + grain
    : Math.max(grain, Math.ceil(quantity / grain) * grain - grain);
}

/**
 * The portion as it was counted, with its weight beside it when the unit is
 * not already a weight: "2 pièces, 120 g". A person counts in pieces and eats
 * in grams, and only one of the two can be checked against a packet.
 */
export function formatPortion(quantity: number, unit: string, grams: number | null): string {
  const said = formatQuantity(quantity, unit);
  if (grams === null || grams <= 0) return said;

  const weighed = `${Math.round(grams)} g`;
  return said === weighed || unit === 'g' || unit === 'ml' ? said : `${said}, ${weighed}`;
}

export function formatQuantity(quantity: number, unit: string): string {
  const rounded = Math.round(quantity * 10) / 10;
  const number = Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toFixed(1).replace('.', ',');

  // French keeps the singular below two, so 1,5 tranche and 2 tranches.
  const plural = PLURALS[unit];
  return `${number} ${plural !== undefined && rounded >= 2 ? plural : unit}`;
}
