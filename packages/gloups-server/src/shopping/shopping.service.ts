import { Effect } from 'effect';
import { and, eq } from 'drizzle-orm';
import * as tables from '../db/schema';
import { requireRow } from '../db/rows';
import { NotFoundException } from '../http/errors';
import { inPantry, type ShoppingInput, type ShoppingItem } from '@mioum/contracts';
import { readKitchen } from '../profile/kitchen';
import type { Database } from '../db/database';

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

  async list(userId: string): Promise<ShoppingItem[]> {
    const rows = await Effect.runPromise(
      this.db.query.shoppingItem.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        with: { planned: { columns: { date: true, title: true } } },
      }),
    );
    return rows.map(toDomain);
  }

  async add(userId: string, input: ShoppingInput): Promise<ShoppingItem> {
    const [row] = await Effect.runPromise(
      this.db
        .insert(tables.shoppingItem)
        .values({ userId, name: input.name, quantity: input.quantity })
        .returning(),
    );
    return toDomain({ ...requireRow(row), planned: null });
  }

  /**
   * What a planned meal needs, minus what is already waiting on the list:
   * planning the same dinner twice must not buy the cabillaud twice.
   */
  async addFromPlanned(userId: string, plannedMealId: string): Promise<ShoppingItem[]> {
    const planned = await Effect.runPromise(
      Effect.map(
        this.db.query.plannedMeal.findFirst({
          where: { id: plannedMealId, userId },
          columns: { id: true, ingredients: true },
        }),
        (row) => row ?? null,
      ),
    );
    if (planned === null) throw new NotFoundException('planned_not_found');

    const ingredients = Array.isArray(planned.ingredients)
      ? (planned.ingredients as { name?: unknown; quantity?: unknown; alternative?: unknown }[])
      : [];
    const [waiting, kitchen] = await Promise.all([
      Effect.runPromise(
        this.db.query.shoppingItem.findMany({ where: { userId, checked: false }, columns: { name: true } }),
      ),
      readKitchen(this.db, userId),
    ]);
    const known = new Set(waiting.map((item) => item.name.toLowerCase()));

    const fresh = ingredients
      .filter((line) => typeof line.name === 'string' && line.name.length > 0)
      .filter((line) => !known.has(String(line.name).toLowerCase()))
      .filter((line) => !inPantry(String(line.name), kitchen.pantry))
      .map((line) => ({
        userId,
        plannedMealId: planned.id,
        name: String(line.name),
        quantity: typeof line.quantity === 'string' ? line.quantity : null,
        alternative: typeof line.alternative === 'string' ? line.alternative : null,
      }));

    if (fresh.length > 0) {
      await Effect.runPromise(this.db.insert(tables.shoppingItem).values(fresh));
    }
    return this.list(userId);
  }

  async check(userId: string, id: string, checked: boolean): Promise<ShoppingItem> {
    const row = await Effect.runPromise(
      this.db.transaction((tx) =>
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
      ),
    );
    return toDomain(row);
  }

  async remove(userId: string, id: string): Promise<void> {
    const [removed] = await Effect.runPromise(
      this.db
        .delete(tables.shoppingItem)
        .where(and(eq(tables.shoppingItem.id, id), eq(tables.shoppingItem.userId, userId)))
        .returning({ id: tables.shoppingItem.id }),
    );
    if (!removed) throw new NotFoundException('item_not_found');
  }

  /** Emptying the list is the person's gesture, never a timer's. */
  async clear(userId: string, onlyChecked: boolean): Promise<void> {
    await Effect.runPromise(
      this.db
        .delete(tables.shoppingItem)
        .where(
          and(
            eq(tables.shoppingItem.userId, userId),
            onlyChecked ? eq(tables.shoppingItem.checked, true) : undefined,
          ),
        ),
    );
  }
}
