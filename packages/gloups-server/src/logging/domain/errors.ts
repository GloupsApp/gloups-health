import { Schema } from 'effect';
import {
  AccountGone,
  AiUnavailable,
  HouseFull,
  QuotaExhausted,
  UnexpectedFailure,
} from '../../shared/domain/refusals';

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

/** A refusal from outside Logging, kept whole so whoever asked can tell one from the other. */
export class MealUpstream extends Schema.TaggedError<MealUpstream, { readonly brand: unique symbol }>()(
  'MealUpstream',
  {
    cause: Schema.Union([AccountGone, AiUnavailable, HouseFull, QuotaExhausted, Schema.instanceOf(UnexpectedFailure)]),
  },
) {}

/** What the app, and the coach reading its tools, call each way a meal can be refused. */
export const MEAL_FAILURE_CODE = {
  AlternativeNotFound: 'alternative_not_found',
  ItemNotFound: 'item_not_found',
  ItemNotMeasurable: 'item_not_measurable',
  LastItem: 'last_item',
  MealNotFound: 'meal_not_found',
  NotFood: 'not_food',
  NothingMeasured: 'nothing_measured',
  WholeMeal: 'whole_meal',
} as const;
