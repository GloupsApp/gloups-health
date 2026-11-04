import { z } from 'zod';

export const shoppingItemSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  /** "300 g", "2 filets", or nothing when the quantity goes without saying. */
  quantity: z.string().nullable().default(null),
  checked: z.boolean().default(false),
  /** The planned meal it was added for, and the day that meal is planned for. */
  plannedMealId: z.string().nullable().default(null),
  plannedDate: z.string().nullable().default(null),
  /** The dishes it is bought for, in a few words, or null for a line typed by hand. */
  usedFor: z.string().nullable().default(null),
  /** Set when it is bought for a batch session. */
  batchId: z.string().nullable().default(null),
  /** What to take instead if the shop has none. */
  alternative: z.string().nullable().default(null),
});

export const shoppingListSchema = z.object({ items: z.array(shoppingItemSchema) });

export const shoppingInputSchema = z.object({
  name: z.string().min(1).max(80),
  quantity: z.string().max(40).nullable().default(null),
});

export type ShoppingItem = z.infer<typeof shoppingItemSchema>;
export type ShoppingInput = z.infer<typeof shoppingInputSchema>;
