import { Schema } from 'effect';

export class FavoriteNotFound extends Schema.TaggedError<
  FavoriteNotFound,
  { readonly brand: unique symbol }
>()('FavoriteNotFound', {}) {}

export class MealNotFound extends Schema.TaggedError<MealNotFound, { readonly brand: unique symbol }>()(
  'MealNotFound',
  {},
) {}

export class ItemNotFound extends Schema.TaggedError<ItemNotFound, { readonly brand: unique symbol }>()(
  'ItemNotFound',
  {},
) {}
