import { Data, Schema } from 'effect';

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

export class AlternativeNotFound extends Schema.TaggedError<
  AlternativeNotFound,
  { readonly brand: unique symbol }
>()('AlternativeNotFound', {}) {}

export class ItemNotMeasurable extends Schema.TaggedError<
  ItemNotMeasurable,
  { readonly brand: unique symbol }
>()('ItemNotMeasurable', {}) {}

/** A meal keeps at least one line. */
export class LastItem extends Schema.TaggedError<LastItem, { readonly brand: unique symbol }>()('LastItem', {}) {}

/** Splitting off every line would leave nothing behind. */
export class WholeMeal extends Schema.TaggedError<WholeMeal, { readonly brand: unique symbol }>()('WholeMeal', {}) {}

export class NothingMeasured extends Schema.TaggedError<
  NothingMeasured,
  { readonly brand: unique symbol }
>()('NothingMeasured', {}) {}

export class NotFood extends Schema.TaggedError<NotFood, { readonly brand: unique symbol }>()('NotFood', {}) {}

/**
 * A refusal from outside Logging, a spent quota or a provider failure, carried
 * whole so that the people asking can still tell one from the other.
 */
export class MealUpstream extends Data.TaggedError('MealUpstream')<{
  readonly cause: Error;
  /** The day's ceiling for everyone, which reads as a busy server rather than a spent quota. */
  readonly busy?: boolean;
}> {}
