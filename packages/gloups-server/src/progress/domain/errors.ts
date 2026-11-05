import { Schema } from 'effect';

export class WeightNotFound extends Schema.TaggedError<WeightNotFound, { readonly brand: unique symbol }>()(
  'WeightNotFound',
  {},
) {}

export class AdjustmentNotFound extends Schema.TaggedError<
  AdjustmentNotFound,
  { readonly brand: unique symbol }
>()('AdjustmentNotFound', {}) {}
