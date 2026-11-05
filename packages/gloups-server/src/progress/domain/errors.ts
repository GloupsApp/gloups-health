import { Schema } from 'effect';

export class WeightNotFound extends Schema.TaggedError<WeightNotFound, { readonly brand: unique symbol }>()(
  'WeightNotFound',
  {},
) {}
