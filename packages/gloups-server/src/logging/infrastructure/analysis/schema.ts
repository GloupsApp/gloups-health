import { Schema } from 'effect';
import {
  estimationItemSchema,
  estimationSchema,
  between,
  integerBetween,
  list,
  modelSchema,
} from '@gloups/contracts';

/**
 * The photo answer, lighter than the meal it becomes: a line matched to Ciqual
 * leaves its figures to the table, so no time goes into numbers that get replaced.
 */
export const photoEstimationItemSchema = Schema.Struct({
  ...estimationItemSchema.fields,
  kcal: Schema.NullOr(integerBetween(0, 5000)),
  proteinG: Schema.NullOr(between(0, 400)),
  carbG: Schema.NullOr(between(0, 800)),
  fatG: Schema.NullOr(between(0, 400)),
  fiberG: Schema.NullOr(between(0, 200)),
  alcoholG: Schema.NullOr(between(0, 300)),
});

export const photoEstimationSchema = Schema.Struct({
  ...estimationSchema.fields,
  items: list(photoEstimationItemSchema, { min: 1, max: 20 }),
});

export type PhotoEstimationItem = typeof photoEstimationItemSchema.Type;
export type PhotoEstimation = typeof photoEstimationSchema.Type;

let cached: Record<string, unknown> | null = null;
let cachedPhoto: Record<string, unknown> | null = null;

/** The estimation shape as JSON Schema, for the prompt. */
export function estimationJsonSchema(): Record<string, unknown> {
  cached ??= modelSchema(estimationSchema);
  return cached;
}

export function photoEstimationJsonSchema(): Record<string, unknown> {
  cachedPhoto ??= modelSchema(photoEstimationSchema);
  return cachedPhoto;
}

export class UnparseableEstimation extends Schema.TaggedError<
  UnparseableEstimation,
  { readonly brand: unique symbol }
>()('UnparseableEstimation', {
  message: Schema.Literals(['estimation_unparseable', 'correction_unparseable']),
}) {}
