import { Array as Arr, DateTime, Effect, Function } from 'effect';
import type { Database } from '../src/db/database';
import { meal, mealItem } from '../src/db/schema';

export function requireRow<T>(row: T | undefined): T {
  if (row === undefined || row === null) throw new Error('Fixture row missing');
  return row;
}

/** A fixed instant from its ISO text, as the `Date` the database columns take. */
export const instant = (iso: string): Date => DateTime.toDateUtc(DateTime.makeUnsafe(iso));

type MealRow = typeof meal.$inferInsert;
type MealItemRows = Omit<typeof mealItem.$inferInsert, 'mealId'>[];

const writeMeal = (db: Database['Service'], data: MealRow, items: MealItemRows) =>
  db.transaction((tx) =>
    Effect.gen(function* () {
      const [inserted] = yield* tx.insert(meal).values(data).returning();
      yield* tx.insert(mealItem).values(Arr.map(items, (item) => ({ ...item, mealId: inserted.id })));
      return inserted;
    }),
  );
type MealWrite = ReturnType<typeof writeMeal>;

/** A meal and its items, written in one transaction. For a test written with `Effect.gen`. */
export const insertMeal: {
  (db: Database['Service'], data: MealRow, items: MealItemRows): MealWrite;
  (data: MealRow, items: MealItemRows): (db: Database['Service']) => MealWrite;
} = Function.dual(3, writeMeal);

/** {@link insertMeal}, as a promise. */
export const insertMealFixture: {
  (db: Database['Service'], data: MealRow, items: MealItemRows): Promise<Effect.Success<MealWrite>>;
  (data: MealRow, items: MealItemRows): (db: Database['Service']) => Promise<Effect.Success<MealWrite>>;
} = Function.dual(3, (db: Database['Service'], data: MealRow, items: MealItemRows) =>
  Effect.runPromise(insertMeal(db, data, items)),
);
