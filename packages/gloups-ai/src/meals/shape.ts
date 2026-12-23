import { Estimation, EstimationItem } from '@gloups/domain/Ai/Estimation';
import { list } from '@gloups/domain/Ai/limits';
import * as Schema from 'effect/Schema';

const { alcoholG, carbG, fatG, fiberG, kcal, proteinG } = EstimationItem.fields;

/**
 * The photo answer, lighter than the meal it becomes: a line matched to Ciqual
 * leaves its figures to the table, so no time goes into numbers that get replaced.
 */
export const PhotoItem = Schema.Struct({
  ...EstimationItem.fields,
  kcal: Schema.NullOr(kcal),
  proteinG: Schema.NullOr(proteinG),
  carbG: Schema.NullOr(carbG),
  fatG: Schema.NullOr(fatG),
  fiberG: Schema.NullOr(fiberG),
  alcoholG: Schema.NullOr(alcoholG),
});
export type PhotoItem = typeof PhotoItem.Type;

export const PhotoEstimation = Schema.Struct({
  ...Estimation.fields,
  items: list(PhotoItem, { min: 1, max: 20 }),
});
export type PhotoEstimation = typeof PhotoEstimation.Type;
