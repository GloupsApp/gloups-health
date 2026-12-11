import { eq } from 'drizzle-orm';
import { Array as Arr, Effect, Predicate, Record as Rec } from 'effect';
import { dual } from 'effect/Function';
import type { Database } from '../../db/database';
import { requireRow } from '../../db/rows';
import { meal, mealItem, mealPhoto } from '../../db/schema';

type MealWrites = Pick<Database['Service'], 'insert' | 'update' | 'query'>;
type ItemValues = Omit<typeof mealItem.$inferInsert, 'mealId'>;
type PhotoValues = Omit<typeof mealPhoto.$inferInsert, 'mealId'>;

/** The transaction comes first when the call is data-first; meal values never carry `insert`. */
const startsWithWrites = (args: IArguments) => Predicate.hasProperty(args[0], 'insert');

const insertInto = (tx: MealWrites, values: typeof meal.$inferInsert, items: ItemValues[] = [], photo?: PhotoValues) =>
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
            .values(Arr.map(items, (item) => ({ ...item, mealId: row.id })))
            .returning();
    return { ...row, items: lines, photos };
  });

export const insertMeal: {
  (
    values: typeof meal.$inferInsert,
    items?: ItemValues[],
    photo?: PhotoValues,
  ): (tx: MealWrites) => ReturnType<typeof insertInto>;
  (
    tx: MealWrites,
    values: typeof meal.$inferInsert,
    items?: ItemValues[],
    photo?: PhotoValues,
  ): ReturnType<typeof insertInto>;
} = dual(startsWithWrites, insertInto);

const updateIn = (
  tx: MealWrites,
  mealId: string,
  patch: Partial<typeof meal.$inferInsert>,
  items: ItemValues[] = [],
) =>
  Effect.gen(function* () {
    const fields: Rec.ReadonlyRecord<string, unknown> = patch;
    if (Arr.some(Rec.values(fields), (value) => value !== undefined)) {
      const [updated] = yield* tx
        .update(meal)
        .set(patch)
        .where(eq(meal.id, mealId))
        .returning({ id: meal.id });
      requireRow(updated);
    }
    if (items.length > 0) {
      yield* tx.insert(mealItem).values(Arr.map(items, (item) => ({ ...item, mealId })));
    }
    const row = yield* tx.query.meal.findFirst({
      where: { id: mealId },
      with: { items: true, photos: true },
    });
    return requireRow(row);
  });

export const updateMeal: {
  (
    mealId: string,
    patch: Partial<typeof meal.$inferInsert>,
    items?: ItemValues[],
  ): (tx: MealWrites) => ReturnType<typeof updateIn>;
  (
    tx: MealWrites,
    mealId: string,
    patch: Partial<typeof meal.$inferInsert>,
    items?: ItemValues[],
  ): ReturnType<typeof updateIn>;
} = dual(startsWithWrites, updateIn);
