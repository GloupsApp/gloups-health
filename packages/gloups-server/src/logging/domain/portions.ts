import { Array as Arr, Number as Num, String as Str } from 'effect';
import { dual } from 'effect/Function';

/**
 * What this person keeps putting right. A correction made by hand is the only
 * ground truth the app ever gets for free, and a food corrected the same way
 * twice is no longer an accident: it is how much they actually serve.
 */
export interface PortionFix {
  name: string;
  unit: string;
  saidQuantity: number;
  realQuantity: number;
}

export interface LearnedPortion {
  name: string;
  unit: string;
  quantity: number;
  /** How many corrections agree on it. */
  times: number;
  /** What the model tends to say instead, as a ratio: 1.3 means it overshoots. */
  drift: number;
}

/** Below this, one stray correction would speak for a food. */
const MIN_AGREEING = 2;
/**
 * Past this, it was not a portion being put right. Somebody typed into the
 * wrong unit, or meant to type at all: a plate is not five times another
 * plate, and teaching that would poison every estimate after it.
 */
const PLAUSIBLE = { min: 0.2, max: 5 };

export const learnedPortions: {
  (limit?: number): (fixes: PortionFix[]) => LearnedPortion[];
  (fixes: PortionFix[], limit?: number): LearnedPortion[];
} = dual((args) => Arr.isArray(args[0]), (fixes: PortionFix[], limit = 8): LearnedPortion[] => {
  const byFood = new Map<string, PortionFix[]>();
  for (const fix of fixes) {
    // A food taken out says nothing about how much of it is served.
    if (fix.realQuantity <= 0) continue;

    const ratio = fix.saidQuantity / fix.realQuantity;
    if (!Num.between(ratio, { minimum: PLAUSIBLE.min, maximum: PLAUSIBLE.max })) continue;
    const key = `${Str.toLowerCase(fix.name)}|${fix.unit}`;
    byFood.set(key, [...(byFood.get(key) ?? []), fix]);
  }

  const learned: LearnedPortion[] = [];
  for (const group of byFood.values()) {
    if (group.length < MIN_AGREEING) continue;

    const real = median(Arr.map(group, (fix) => fix.realQuantity));
    const said = median(Arr.map(group, (fix) => fix.saidQuantity));
    learned.push({
      name: group[0].name,
      unit: group[0].unit,
      quantity: Num.round(real, 1),
      times: group.length,
      drift: said === 0 ? 1 : Num.round(said / real, 2),
    });
  }

  return learned.sort((a, b) => b.times - a.times).slice(0, limit);
});

export function describePortions(portions: LearnedPortion[]): string {
  return Arr.join(
    Arr.map(portions, (portion) => {
      const off =
        portion.drift >= 1.2
          ? `, tu la surestimes d'environ ${Math.round((portion.drift - 1) * 100)} %`
          : portion.drift <= 0.83
            ? `, tu la sous-estimes d'environ ${Math.round((1 / portion.drift - 1) * 100)} %`
            : '';

      return (
        `- ${portion.name}: ${portion.quantity} ${portion.unit} chez elle${off}` +
        `${portion.times > 2 ? ` (rectifié ${portion.times} fois)` : ''}`
      );
    }),
    '\n',
  );
}

/** The middle of what was said, which one wild correction cannot move. */
function median(values: number[]): number {
  const sorted = Arr.sort(values, Num.Order);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}
