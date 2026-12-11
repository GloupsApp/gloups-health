import * as Arr from 'effect/Array';
import * as Num from 'effect/Number';
import * as Option from 'effect/Option';
import * as Rec from 'effect/Record';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';
import { integerBetween } from './schema';

/**
 * 'unknown' is the EFSA's silence: most additives have not been re-evaluated.
 * 'unread' is ours: the verdict could not be fetched, so nothing is claimed.
 */
export const additiveRiskSchema = Schema.Literals(['high', 'moderate', 'none', 'unknown', 'unread']);

export const productScoreSchema = Schema.Struct({
  value: integerBetween(0, 100),
  band: Schema.Literals(['excellent', 'good', 'poor', 'bad']),
  nutrition: Schema.Int,
  additives: Schema.Int,
  processing: Schema.Int,
  organic: Schema.Int,
  /** The additive that held the whole product down, if one did. */
  cappedBy: Schema.NullOr(Schema.String),
});

export type AdditiveRisk = typeof additiveRiskSchema.Type;
export type ProductScore = typeof productScoreSchema.Type;

export interface ScoreInput {
  /**
   * The Nutri-Score letter, not its raw points: drinks are scored on their own
   * point scale, so points from a soda and points from a cheese do not compare.
   */
  nutriscoreGrade: string | null;
  novaGroup: number | null;
  additives: { code: string; risk: AdditiveRisk }[];
  organic: boolean;
}

/**
 * Gloups's own reading: nutrition weighs most, additives next, then
 * how far the food is from the kitchen, then organic. Every part is shown to
 * the person, so a figure they disagree with can be traced back.
 */
const MAX_NUTRITION = 55;
const MAX_ADDITIVES = 25;
const MAX_PROCESSING = 10;
const MAX_ORGANIC = 10;

const NUTRITION_POINTS: Record<string, number> = { a: MAX_NUTRITION, b: 41, c: 28, d: 14, e: 0 };

/** One additive the EFSA flags for overexposure keeps the product out of "good". */
const HIGH_RISK_CEILING = 49;
const MODERATE_PENALTY = 8;
const UNKNOWN_PENALTY = 2;
const UNKNOWN_PENALTY_FLOOR = 6;

const PROCESSING_POINTS: Record<number, number> = { 1: 10, 2: 7, 3: 3, 4: 0 };

export function scoreProduct(input: ScoreInput): ProductScore | null {
  // Without the official nutrition rating there is no honest figure to give.
  if (input.nutriscoreGrade === null) return null;
  const grade = Str.toLowerCase(input.nutriscoreGrade);
  if (!Rec.has(NUTRITION_POINTS, grade)) return null;
  const nutrition = NUTRITION_POINTS[grade];

  const high = Option.getOrNull(Arr.findFirst(input.additives, (additive) => additive.risk === 'high'));
  const moderates = Arr.filter(input.additives, (additive) => additive.risk === 'moderate').length;
  // An unread verdict weighs as an unknown one: the figure does not move when a
  // fetch fails, and the fiche says the additive is unchecked.
  const unknowns = Arr.filter(
    input.additives,
    (additive) => additive.risk === 'unknown' || additive.risk === 'unread',
  ).length;

  const additives =
    high !== null
      ? 0
      : Math.round(
          Num.clamp(
            MAX_ADDITIVES -
              moderates * MODERATE_PENALTY -
              Math.min(UNKNOWN_PENALTY_FLOOR, unknowns * UNKNOWN_PENALTY),
            { minimum: 0, maximum: MAX_ADDITIVES },
          ),
        );

  const processing =
    input.novaGroup === null ? MAX_PROCESSING : (PROCESSING_POINTS[input.novaGroup] ?? 0);
  const organic = input.organic ? MAX_ORGANIC : 0;

  const raw = nutrition + additives + processing + organic;
  const value = high !== null ? Math.min(raw, HIGH_RISK_CEILING) : raw;

  return {
    value,
    band: bandFor(value),
    nutrition,
    additives,
    processing,
    organic,
    cappedBy: high !== null && raw > HIGH_RISK_CEILING ? high.code : null,
  };
}

function bandFor(value: number): ProductScore['band'] {
  if (value >= 75) return 'excellent';
  if (value >= 50) return 'good';
  if (value >= 25) return 'poor';
  return 'bad';
}
