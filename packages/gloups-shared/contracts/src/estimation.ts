import { z } from 'zod';
import { itemAlternativeSchema } from './meal';

/**
 * What the model is asked to return. It never returns totals: the server sums
 * the items, so a meal's total can never disagree with its own lines.
 */
export const estimationItemSchema = z.object({
  name: z.string().min(1).max(80),
  quantity: z.number().positive(),
  unit: z.string().min(1).max(24),
  /** The same portion in grams, whatever it was counted in. */
  grams: z.number().min(0).max(5000),
  /**
   * The Ciqual entry this food was matched to, or null when none fits. When
   * set, the figures come from the table and the grams, not from the model.
   */
  ciqualCode: z.number().int().nullable(),
  /** Set on fat, oil or butter assumed from the cooking rather than seen. */
  hidden: z.boolean().default(false),
  kcal: z.number().int().min(0).max(5000),
  proteinG: z.number().min(0).max(400),
  carbG: z.number().min(0).max(800),
  fatG: z.number().min(0).max(400),
  fiberG: z.number().min(0).max(200),
  /** Pure ethanol, not the volume of the drink. */
  alcoholG: z.number().min(0).max(300),
  /** Empty unless the food could honestly be something else. */
  alternatives: z.array(itemAlternativeSchema).max(2),
  confidence: z.number().min(0).max(1),
});

export const estimationSchema = z.object({
  title: z.string().min(1).max(80),
  mealType: z.enum(['breakfast', 'lunch', 'dinner', 'snack']),
  items: z.array(estimationItemSchema).min(1).max(20),
  /** How wide the plausible range is, as a fraction of the total. */
  uncertainty: z.number().min(0).max(0.6),
  /** Set when the input does not describe food at all. */
  notFood: z.boolean(),
  /**
   * What the quantities were measured against on a photo, in the model's own
   * words. Empty from a sentence, where nothing was measured from an image.
   *
   * Required rather than defaulted: a field the schema lets the model skip is
   * a field the model skips, and this one has to be thought about first.
   */
  scale: z.string().max(80),
});

export type EstimationItem = z.infer<typeof estimationItemSchema>;
export type Estimation = z.infer<typeof estimationSchema>;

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
export function totalsFromEstimation(
  estimation: Estimation,
  minUncertainty = 0,
): EstimationTotals {
  const sum = (pick: (item: EstimationItem) => number) =>
    estimation.items.reduce((total, item) => total + pick(item), 0);

  const totalKcal = Math.round(sum((item) => item.kcal));
  const spread = Math.round(totalKcal * Math.max(estimation.uncertainty, minUncertainty));

  return {
    totalKcal,
    kcalLow: Math.max(0, totalKcal - spread),
    kcalHigh: totalKcal + spread,
    proteinG: Math.round(sum((item) => item.proteinG) * 10) / 10,
    carbG: Math.round(sum((item) => item.carbG) * 10) / 10,
    fatG: Math.round(sum((item) => item.fatG) * 10) / 10,
    fiberG: Math.round(sum((item) => item.fiberG) * 10) / 10,
    alcoholG: Math.round(sum((item) => item.alcoholG) * 10) / 10,
  };
}
