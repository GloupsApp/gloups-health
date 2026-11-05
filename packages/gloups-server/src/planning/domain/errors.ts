import { Schema } from 'effect';

export class PlannedMealNotFound extends Schema.TaggedError<PlannedMealNotFound, { readonly brand: unique symbol }>()(
  'PlannedMealNotFound',
  {},
) {}

export class SourceMealNotFound extends Schema.TaggedError<SourceMealNotFound, { readonly brand: unique symbol }>()(
  'SourceMealNotFound',
  {},
) {}

export class ShoppingItemNotFound extends Schema.TaggedError<
  ShoppingItemNotFound,
  { readonly brand: unique symbol }
>()('ShoppingItemNotFound', {}) {}

export class BatchNotFound extends Schema.TaggedError<BatchNotFound, { readonly brand: unique symbol }>()(
  'BatchNotFound',
  {},
) {}

export class RecipeNotFound extends Schema.TaggedError<RecipeNotFound, { readonly brand: unique symbol }>()(
  'RecipeNotFound',
  {},
) {}

/** The model answered, but nothing in the answer can be cooked. */
export class BatchNotWritten extends Schema.TaggedError<
  BatchNotWritten,
  { readonly brand: unique symbol }
>()('BatchNotWritten', {}) {}
