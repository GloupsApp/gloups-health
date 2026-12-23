import * as Arr from 'effect/Array';
import { dual } from 'effect/Function';
import * as Num from 'effect/Number';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

/**
 * What this person keeps putting right. A correction made by hand is the only
 * ground truth the app ever gets for free, and a food corrected the same way
 * twice is no longer an accident: it is how much they actually serve.
 */
export const PortionFix = Schema.Struct({
  name: Schema.String,
  unit: Schema.String,
  saidQuantity: Schema.Finite,
  /** 0 for a food taken out. */
  realQuantity: Schema.Finite,
});
export type PortionFix = typeof PortionFix.Type;

export interface LearnedPortion {
  readonly name: string;
  readonly unit: string;
  readonly quantity: number;
  /** How many corrections agree on it. */
  readonly times: number;
  /** What the model tends to say instead, as a ratio: 1.3 means it overshoots. */
  readonly drift: number;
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
  (limit?: number): (fixes: readonly PortionFix[]) => LearnedPortion[];
  (fixes: readonly PortionFix[], limit?: number): LearnedPortion[];
} = dual((args) => Arr.isArray(args[0]), (fixes: readonly PortionFix[], limit = 8): LearnedPortion[] => {
  const byFood = new Map<string, Arr.NonEmptyArray<PortionFix>>();
  for (const fix of fixes) {
    // A food taken out says nothing about how much of it is served.
    if (fix.realQuantity <= 0) continue;

    const ratio = fix.saidQuantity / fix.realQuantity;
    if (!Num.between(ratio, { minimum: PLAUSIBLE.min, maximum: PLAUSIBLE.max })) continue;
    const key = `${Str.toLowerCase(fix.name)}|${fix.unit}`;
    const seen = byFood.get(key);
    byFood.set(key, seen === undefined ? [fix] : [...seen, fix]);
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

/** The middle of what was said, which one wild correction cannot move. */
function median(values: Arr.NonEmptyArray<number>): number {
  const sorted = Arr.sort(values, Num.Order);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? sorted[0];
  return sorted.length % 2 === 0 ? ((sorted[middle - 1] ?? upper) + upper) / 2 : upper;
}
