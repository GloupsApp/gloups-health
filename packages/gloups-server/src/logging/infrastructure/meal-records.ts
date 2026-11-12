import { eq } from 'drizzle-orm';
import { Effect } from 'effect';
import type { Database } from '../../db/database';
import { requireRow } from '../../db/rows';
import { meal, mealItem, mealPhoto } from '../../db/schema';

type MealWrites = Pick<Database['Service'], 'insert' | 'update' | 'query'>;
type ItemValues = Omit<typeof mealItem.$inferInsert, 'mealId'>;
type PhotoValues = Omit<typeof mealPhoto.$inferInsert, 'mealId'>;

export const insertMeal = (
  tx: MealWrites,
  values: typeof meal.$inferInsert,
  items: ItemValues[] = [],
  photo?: PhotoValues,
) =>
  Effect.gen(function* () {
    const [created] = yield* tx.insert(meal).values(values).returning();
    const row = requireRow(created);
    const photos =
      photo === undefined
        ? []
        : yield* tx
            .insert(mealPhoto)
            .values({ ...photo, mealId: row.id })
            .returning();
    const lines =
      items.length === 0
        ? []
        : yield* tx
            .insert(mealItem)
            .values(items.map((item) => ({ ...item, mealId: row.id })))
            .returning();
    return { ...row, items: lines, photos };
  });

export const updateMeal = (
  tx: MealWrites,
  mealId: string,
  patch: Partial<typeof meal.$inferInsert>,
  items: ItemValues[] = [],
) =>
  Effect.gen(function* () {
    if (Object.values(patch).some((value) => value !== undefined)) {
      const [updated] = yield* tx
        .update(meal)
        .set(patch)
        .where(eq(meal.id, mealId))
        .returning({ id: meal.id });
      requireRow(updated);
    }
    if (items.length > 0) {
      yield* tx.insert(mealItem).values(items.map((item) => ({ ...item, mealId })));
    }
    const row = yield* tx.query.meal.findFirst({
      where: { id: mealId },
      with: { items: true, photos: true },
    });
    return requireRow(row);
  });
