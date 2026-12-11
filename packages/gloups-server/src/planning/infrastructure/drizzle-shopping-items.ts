import { text, list, orElse, parse, safeParse, withDefault } from '@gloups/contracts';
import type { ShoppingInput, ShoppingItem } from '@gloups/contracts';
import { and, eq } from 'drizzle-orm';
import { Array as Arr, DateTime, Effect, Layer, Schema } from 'effect';
import { Database } from '../../db/database';
import { requireRow } from '../../db/rows';
import * as tables from '../../db/schema';
import type { UserId } from '../../shared/domain/user-id';
import { ShoppingItems } from '../application/shopping-items';
import type { PlannedMealId } from '../domain/planned-meal';
import type { ShoppingItemId, ShoppingLine } from '../domain/shopping';

const shoppingIngredient = Schema.Struct({
  name: text(1),
  quantity: withDefault(orElse(Schema.NullOr(Schema.String), null), null),
  alternative: withDefault(orElse(Schema.NullOr(Schema.String), null), null),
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
    plannedDate: row.planned === null ? null : DateTime.formatIsoDateUtc(DateTime.fromDateUnsafe(row.planned.date)),
    usedFor: row.usedFor ?? row.planned?.title ?? null,
    batchId: row.batchId,
    alternative: row.alternative,
  };
}

/** A line the model wrote badly is left out, and the others still reach the list. */
function readLines(ingredients: unknown): ShoppingLine[] {
  return Arr.flatMap(parse(orElse(list(Schema.Unknown), []), ingredients), (ingredient) => {
    const parsed = safeParse(shoppingIngredient, ingredient);
    return parsed.success ? [parsed.data] : [];
  });
}

export const shoppingItemsLayer = Layer.effect(
  ShoppingItems,
  Effect.gen(function* () {
    const db = yield* Database;

    const list = (userId: UserId) =>
      db.query.shoppingItem
        .findMany({
          where: { userId },
          orderBy: { createdAt: 'asc' },
          with: { planned: { columns: { date: true, title: true } } },
        })
        .pipe(
          Effect.map(Arr.map(toDomain)),
          Effect.orDie,
        );

    const add = (userId: UserId, input: ShoppingInput) =>
      db
        .insert(tables.shoppingItem)
        .values({ userId, name: input.name, quantity: input.quantity })
        .returning()
        .pipe(
          Effect.map(([row]) => toDomain({ ...requireRow(row), planned: null })),
          Effect.orDie,
        );

    const plannedLines = (userId: UserId, id: PlannedMealId) =>
      db.query.plannedMeal
        .findFirst({ where: { id, userId }, columns: { ingredients: true } })
        .pipe(
          Effect.map((planned) => (planned === undefined ? undefined : readLines(planned.ingredients))),
          Effect.orDie,
        );

    const waiting = (userId: UserId) =>
      db.query.shoppingItem.findMany({ where: { userId, checked: false }, columns: { name: true } }).pipe(
        Effect.map(Arr.map(({ name }) => name)),
        Effect.orDie,
      );

    const addPlannedLines = (userId: UserId, id: PlannedMealId, lines: readonly ShoppingLine[]) =>
      db
        .insert(tables.shoppingItem)
        .values(Arr.map(lines, (line) => ({ userId, plannedMealId: id, ...line })))
        .pipe(Effect.asVoid, Effect.orDie);

    const check = (userId: UserId, id: ShoppingItemId, checked: boolean) =>
      db
        .transaction((tx) =>
          Effect.gen(function* () {
            const [updated] = yield* tx
              .update(tables.shoppingItem)
              .set({ checked })
              .where(and(eq(tables.shoppingItem.id, id), eq(tables.shoppingItem.userId, userId)))
              .returning({ id: tables.shoppingItem.id });
            if (updated === undefined) return undefined;
            const row = yield* tx.query.shoppingItem.findFirst({
              where: { id, userId },
              with: { planned: { columns: { date: true, title: true } } },
            });
            return toDomain(requireRow(row));
          }),
        )
        .pipe(Effect.orDie);

    const remove = (userId: UserId, id: ShoppingItemId) =>
      db
        .delete(tables.shoppingItem)
        .where(and(eq(tables.shoppingItem.id, id), eq(tables.shoppingItem.userId, userId)))
        .returning({ id: tables.shoppingItem.id })
        .pipe(
          Effect.map((rows) => rows.length > 0),
          Effect.orDie,
        );

    const clear = (userId: UserId, onlyChecked: boolean) =>
      db
        .delete(tables.shoppingItem)
        .where(
          and(
            eq(tables.shoppingItem.userId, userId),
            onlyChecked ? eq(tables.shoppingItem.checked, true) : undefined,
          ),
        )
        .pipe(Effect.asVoid, Effect.orDie);

    return ShoppingItems.of({ list, add, plannedLines, waiting, addPlannedLines, check, remove, clear });
  }),
);
