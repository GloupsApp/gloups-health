import * as Arr from 'effect/Array';
import { dual } from 'effect/Function';
import * as Num from 'effect/Number';
import * as Schema from 'effect/Schema';
import { text, maxText, positive, between, integerBetween, list, withDefault } from './schema';
import { itemAlternativeSchema } from './meal';

/**
 * What the model is asked to return. It never returns totals: the server sums
 * the items, so a meal's total can never disagree with its own lines.
 */
export const estimationItemSchema = Schema.Struct({
  name: text(1, 80),
  quantity: positive,
  unit: text(1, 24),
  /** The same portion in grams, whatever it was counted in. */
  grams: between(0, 5000),
  /**
   * The Ciqual entry this food was matched to, or null when none fits. When
   * set, the figures come from the table and the grams, not from the model.
   */
  ciqualCode: Schema.NullOr(Schema.Int),
  /** Set on fat, oil or butter assumed from the cooking rather than seen. */
  hidden: withDefault(Schema.Boolean, false),
  kcal: integerBetween(0, 5000),
  proteinG: between(0, 400),
  carbG: between(0, 800),
  fatG: between(0, 400),
  fiberG: between(0, 200),
  /** Pure ethanol, not the volume of the drink. */
  alcoholG: between(0, 300),
  /** Empty unless the food could honestly be something else. */
  alternatives: list(itemAlternativeSchema, { max: 2 }),
  confidence: between(0, 1),
});

export const estimationSchema = Schema.Struct({
  title: text(1, 80),
  mealType: Schema.Literals(['breakfast', 'lunch', 'dinner', 'snack']),
  items: list(estimationItemSchema, { min: 1, max: 20 }),
  /** How wide the plausible range is, as a fraction of the total. */
  uncertainty: between(0, 0.6),
  /** Set when the input does not describe food at all. */
  notFood: Schema.Boolean,
  /**
   * What the quantities were measured against on a photo, in the model's own
   * words. Empty from a sentence, where nothing was measured from an image.
   *
   * Required rather than defaulted: a field the schema lets the model skip is
   * a field the model skips, and this one has to be thought about first.
   */
  scale: maxText(80),
});

export type EstimationItem = typeof estimationItemSchema.Type;
export type Estimation = typeof estimationSchema.Type;

export interface EstimationTotals {
  totalKcal: number;
  kcalLow: number;
  kcalHigh: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  fiberG: number;
  alcoholG: number;
}

/**
 * A smaller model is not less confident, it is less accurate, and it reports
 * the same uncertainty as the big one. The floor keeps the range honest about
 * which model did the work.
 */
export const totalsFromEstimation: {
  (minUncertainty?: number): (estimation: Estimation) => EstimationTotals;
  (estimation: Estimation, minUncertainty?: number): EstimationTotals;
} = dual(
  (args) => typeof args[0] === 'object',
  (estimation: Estimation, minUncertainty = 0): EstimationTotals => {
    const sum = (pick: (item: EstimationItem) => number) => Num.sumAll(Arr.map(estimation.items, pick));

    const totalKcal = Math.round(sum((item) => item.kcal));
    const spread = Math.round(totalKcal * Math.max(estimation.uncertainty, minUncertainty));

    return {
      totalKcal,
      kcalLow: Math.max(0, totalKcal - spread),
      kcalHigh: totalKcal + spread,
      proteinG: Num.round(sum((item) => item.proteinG), 1),
      carbG: Num.round(sum((item) => item.carbG), 1),
      fatG: Num.round(sum((item) => item.fatG), 1),
      fiberG: Num.round(sum((item) => item.fiberG), 1),
      alcoholG: Num.round(sum((item) => item.alcoholG), 1),
    };
  },
);
