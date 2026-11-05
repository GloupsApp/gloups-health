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
