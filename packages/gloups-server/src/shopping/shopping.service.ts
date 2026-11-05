import { Effect } from 'effect';
import { and, eq } from 'drizzle-orm';
import * as tables from '../db/schema';
import { requireRow } from '../db/rows';
import { NotFoundException } from '../http/errors';
import { inPantry, type ShoppingInput, type ShoppingItem } from '@mioum/contracts';
import { z } from 'zod';
import { lockPlannedMeals } from '../planning/infrastructure/plan-lock';
import { readKitchen } from '../profile/kitchen';
import type { Database } from '../db/database';

const shoppingIngredient = z.object({
  name: z.string().min(1),
  quantity: z.string().nullable().catch(null),
  alternative: z.string().nullable().catch(null),
});

type Row = {
  id: string;
  name: string;
  quantity: string | null;
  checked: boolean;
  plannedMealId: string | null;
  batchId: string | null;
  usedFor: string | null;
  alternative: string | null;
  planned: { date: Date; title: string } | null;
};

function toDomain(row: Row): ShoppingItem {
  return {
    id: row.id,
    name: row.name,
    quantity: row.quantity,
    checked: row.checked,
    plannedMealId: row.plannedMealId,
    plannedDate: row.planned === null ? null : row.planned.date.toISOString().slice(0, 10),
    usedFor: row.usedFor ?? row.planned?.title ?? null,
    batchId: row.batchId,
    alternative: row.alternative,
  };
}

export class ShoppingService {
  constructor(private readonly db: Database) {}

  list(userId: string) {
    return Effect.gen({ self: this }, function* () {
      const rows = yield* this.db.query.shoppingItem.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        with: { planned: { columns: { date: true, title: true } } },
      });
      return rows.map(toDomain);
    });
  }

  add(userId: string, input: ShoppingInput) {
    return Effect.gen({ self: this }, function* () {
      const [row] = yield* this.db
        .insert(tables.shoppingItem)
        .values({ userId, name: input.name, quantity: input.quantity })
        .returning();
      return toDomain({ ...requireRow(row), planned: null });
    });
  }

  /**
   * What a planned meal needs, minus what is already waiting on the list:
   * planning the same dinner twice must not buy the cabillaud twice.
   */
  addFromPlanned(userId: string, plannedMealId: string) {
    return this.db.transaction((tx) =>
      Effect.gen({ self: this }, function* () {
        yield* lockPlannedMeals(tx, userId);
        const planned = yield* tx.query.plannedMeal.findFirst({
          where: { id: plannedMealId, userId },
          columns: { id: true, ingredients: true },
        });
        if (!planned) return yield* Effect.fail(new NotFoundException('planned_not_found'));

        const ingredients = z.array(z.unknown()).catch([]).parse(planned.ingredients);
        const waiting = yield* tx.query.shoppingItem.findMany({
          where: { userId, checked: false },
          columns: { name: true },
        });
        const kitchen = yield* readKitchen(tx, userId);
        const known = new Set(waiting.map((item) => item.name.toLowerCase()));

        const fresh = ingredients.flatMap((ingredient) => {
          const parsed = shoppingIngredient.safeParse(ingredient);
          if (!parsed.success) return [];
          const { name } = parsed.data;
          if (known.has(name.toLowerCase()) || inPantry(name, kitchen.pantry)) return [];
          return [{ userId, plannedMealId: planned.id, ...parsed.data }];
        });

        if (fresh.length > 0) {
          yield* tx.insert(tables.shoppingItem).values(fresh);
        }
        return yield* this.list(userId);
      }),
    );
  }

  check(userId: string, id: string, checked: boolean) {
    return Effect.gen({ self: this }, function* () {
      const row = yield* this.db.transaction((tx) =>
        Effect.gen(function* () {
          const [updated] = yield* tx
            .update(tables.shoppingItem)
            .set({ checked })
            .where(and(eq(tables.shoppingItem.id, id), eq(tables.shoppingItem.userId, userId)))
            .returning({ id: tables.shoppingItem.id });
          if (!updated) return yield* Effect.fail(new NotFoundException('item_not_found'));
          return requireRow(
            yield* tx.query.shoppingItem.findFirst({
              where: { id, userId },
              with: { planned: { columns: { date: true, title: true } } },
            }),
          );
        }),
      );
      return toDomain(row);
    });
  }

  remove(userId: string, id: string) {
    return Effect.gen({ self: this }, function* () {
      const [removed] = yield* this.db
        .delete(tables.shoppingItem)
        .where(and(eq(tables.shoppingItem.id, id), eq(tables.shoppingItem.userId, userId)))
        .returning({ id: tables.shoppingItem.id });
      if (!removed) return yield* Effect.fail(new NotFoundException('item_not_found'));
    });
  }

  /** Emptying the list is the person's gesture, never a timer's. */
  clear(userId: string, onlyChecked: boolean) {
    return Effect.gen({ self: this }, function* () {
      yield* this.db
        .delete(tables.shoppingItem)
        .where(
          and(
            eq(tables.shoppingItem.userId, userId),
            onlyChecked ? eq(tables.shoppingItem.checked, true) : undefined,
          ),
        );
    });
  }
}
