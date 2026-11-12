import { Effect } from 'effect';
import type { Database } from '../src/db/database';
import { meal, mealItem } from '../src/db/schema';

export function requireRow<T>(row: T | undefined): T {
  if (!row) throw new Error('Fixture row missing');
  return row;
}

export function insertMealFixture(
  db: Database['Service'],
  data: typeof meal.$inferInsert,
  items: Omit<typeof mealItem.$inferInsert, 'mealId'>[],
) {
  return Effect.runPromise(
    db.transaction((tx) =>
      Effect.gen(function* () {
        const [inserted] = yield* tx.insert(meal).values(data).returning();
        yield* tx.insert(mealItem).values(items.map((item) => ({ ...item, mealId: inserted.id })));
        return inserted;
      }),
    ),
  );
}
