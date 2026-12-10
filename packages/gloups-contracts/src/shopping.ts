import * as Schema from 'effect/Schema';
import { text, maxText, list, withDefault } from './schema';

export const shoppingItemSchema = Schema.Struct({
  id: Schema.String,
  name: text(1),
  /** "300 g", "2 filets", or nothing when the quantity goes without saying. */
  quantity: withDefault(Schema.NullOr(Schema.String), null),
  checked: withDefault(Schema.Boolean, false),
  /** The planned meal it was added for, and the day that meal is planned for. */
  plannedMealId: withDefault(Schema.NullOr(Schema.String), null),
  plannedDate: withDefault(Schema.NullOr(Schema.String), null),
  /** The dishes it is bought for, in a few words, or null for a line typed by hand. */
  usedFor: withDefault(Schema.NullOr(Schema.String), null),
  /** Set when it is bought for a batch session. */
  batchId: withDefault(Schema.NullOr(Schema.String), null),
  /** What to take instead if the shop has none. */
  alternative: withDefault(Schema.NullOr(Schema.String), null),
});

export const shoppingListSchema = Schema.Struct({ items: list(shoppingItemSchema) });

export const shoppingInputSchema = Schema.Struct({
  name: text(1, 80),
  quantity: withDefault(Schema.NullOr(maxText(40)), null),
});

export type ShoppingItem = typeof shoppingItemSchema.Type;
export type ShoppingInput = typeof shoppingInputSchema.Type;
