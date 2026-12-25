import * as Schema from 'effect/Schema';

export const NutrientKey = Schema.Literals([
  'energy',
  'sugars',
  'saturatedFat',
  'fat',
  'salt',
  'fiber',
  'protein',
]);
export type NutrientKey = typeof NutrientKey.Type;

export const NutrientFinding = Schema.Struct({
  key: NutrientKey,
  level: Schema.Literals(['low', 'moderate', 'high']),
  /** Grams per 100 g, or kilocalories per 100 g for energy. */
  value: Schema.Finite,
  /** Whether this counts for the product or against it. */
  tone: Schema.Literals(['good', 'watch', 'bad']),
});
export type NutrientFinding = typeof NutrientFinding.Type;

export interface NutrientInput {
  readonly energyKcal: number;
  readonly sugars: number | null;
  readonly saturatedFat: number | null;
  readonly fat: number | null;
  readonly salt: number | null;
  readonly fiber: number | null;
  readonly protein: number | null;
  /** Drinks are judged on half the thresholds, as the FSA scale does. */
  readonly beverage: boolean;
}

/**
 * Thresholds per 100 g from the UK FSA front-of-pack scale, the one behind the
 * green, amber and red labels. Energy is not part of it, so its two marks are
 * ours and are stated as such in the app.
 */
const WATCHED = {
  energy: { high: 400, low: 100 },
  sugars: { high: 22.5, low: 5 },
  saturatedFat: { high: 5, low: 1.5 },
  fat: { high: 17.5, low: 3 },
  salt: { high: 1.5, low: 0.3 },
};

/** The two marks a food is judged on, or a drink, which has half of them. */
export const marksOf = ({
  beverage,
  key,
}: {
  readonly key: keyof typeof WATCHED;
  readonly beverage: boolean;
}): { readonly high: number; readonly low: number } => {
  const { high, low } = WATCHED[key];
  if (!beverage) return { high, low };

  // FSA halves every mark for drinks except low salt, which stays at 0.3 g.
  return { high: high / 2, low: key === 'salt' ? low : low / 2 };
};

/** EU regulation 1924/2006: "source of fibre" at 3 g, "high in fibre" at 6 g. */
const FIBER_HIGH = 6;
const FIBER_MODERATE = 3;

/** Same regulation, protein is a share of energy rather than a weight. */
const PROTEIN_HIGH_SHARE = 0.2;
const PROTEIN_MODERATE_SHARE = 0.12;
const KCAL_PER_G_PROTEIN = 4;

/**
 * What is worth saying about a product's nutrients, worst first. Fibre and
 * protein only ever appear in favour: an oil with no fibre is not a fault.
 */
export function assessNutrients(input: NutrientInput): NutrientFinding[] {
  const findings: NutrientFinding[] = [];

  const watched = [
    ['energy', input.energyKcal],
    ['sugars', input.sugars],
    ['saturatedFat', input.saturatedFat],
    ['fat', input.fat],
    ['salt', input.salt],
  ] as const;

  for (const [key, value] of watched) {
    if (value === null) continue;

    const { high, low } = marksOf({ key, beverage: input.beverage });
    const level = value > high ? 'high' : value <= low ? 'low' : 'moderate';
    findings.push({
      key,
      level,
      value,
      tone: level === 'high' ? 'bad' : level === 'low' ? 'good' : 'watch',
    });
  }

  if (input.fiber !== null && input.fiber >= FIBER_MODERATE) {
    findings.push({
      key: 'fiber',
      level: input.fiber >= FIBER_HIGH ? 'high' : 'moderate',
      value: input.fiber,
      tone: 'good',
    });
  }

  if (input.protein !== null && input.energyKcal > 0) {
    const share = (input.protein * KCAL_PER_G_PROTEIN) / input.energyKcal;
    if (share >= PROTEIN_MODERATE_SHARE) {
      findings.push({
        key: 'protein',
        level: share >= PROTEIN_HIGH_SHARE ? 'high' : 'moderate',
        value: input.protein,
        tone: 'good',
      });
    }
  }

  const rank = { bad: 0, watch: 1, good: 2 };
  return findings.sort((a, b) => rank[a.tone] - rank[b.tone]);
}
