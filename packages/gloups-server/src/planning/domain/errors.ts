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

/** Every slot asked for is on a day with nothing left to give. */
export class WeekFull extends Schema.TaggedError<WeekFull, { readonly brand: unique symbol }>()(
  'WeekFull',
  {},
) {}

/** The model answered, but no meal of the week can be read from it. */
export class WeekNotWritten extends Schema.TaggedError<WeekNotWritten, { readonly brand: unique symbol }>()(
  'WeekNotWritten',
  {},
) {}

/** The model answered, but no idea can be read from it. */
export class IdeasNotWritten extends Schema.TaggedError<
  IdeasNotWritten,
  { readonly brand: unique symbol }
>()('IdeasNotWritten', {}) {}
