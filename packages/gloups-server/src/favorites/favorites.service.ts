import { Effect } from 'effect';
import { and, eq, sql } from 'drizzle-orm';
import * as tables from '../db/schema';
import { requireRow } from '../db/rows';
import { NotFoundException } from '../http/errors';
import { favoriteLineSchema, type Favorite, type FavoriteLine, type FoodSuggestion } from '@mioum/contracts';
import type { Database } from '../db/database';

/** Enough recent lines to cover what someone eats in a fortnight. */
const RECENT_ITEMS = 300;
const SUGGESTIONS = 24;

export class FavoritesService {
  constructor(private readonly db: Database) {}

  list(userId: string) {
    return Effect.gen({ self: this }, function* () {
      const rows = yield* this.db.query.favorite.findMany({
        where: { userId },
        orderBy: { uses: 'desc', createdAt: 'desc' },
      });
      return rows.map(toDomainFavorite);
    });
  }

  /**
   * Pins a whole meal, or one of its foods. What is stored is a copy: the
   * meal can be edited or deleted afterwards without touching the favourite.
   */
  pin(userId: string, input: { mealId: string; itemId?: string }) {
    return Effect.gen({ self: this }, function* () {
      const meal = yield* this.db.query.meal.findFirst({
        where: { id: input.mealId, userId },
        with: { items: { orderBy: { position: 'asc' } } },
      });
      if (!meal) return yield* Effect.fail(new NotFoundException('meal_not_found'));

      const lines =
        input.itemId === undefined ? meal.items : meal.items.filter((item) => item.id === input.itemId);
      if (lines.length === 0) return yield* Effect.fail(new NotFoundException('item_not_found'));

      const items: FavoriteLine[] = lines.map((item) => ({
        name: item.name,
        quantity: item.quantity,
        unit: item.unit,
        grams: item.grams,
        hidden: item.hidden,
        kcal: item.kcal,
        proteinG: item.proteinG,
        carbG: item.carbG,
        fatG: item.fatG,
        fiberG: item.fiberG,
        alcoholG: item.alcoholG,
      }));

      const row = yield* Effect.map(
        this.db
          .insert(tables.favorite)
          .values({
            userId,
            kind: input.itemId === undefined ? 'MEAL' : 'FOOD',
            title: input.itemId === undefined ? meal.title : items[0].name,
            items,
            totalKcal: Math.round(items.reduce((total, item) => total + item.kcal, 0)),
            sourceMealId: meal.id,
            sourceItemId: input.itemId ?? null,
          })
          .returning(),
        (rows) => requireRow(rows[0]),
      );

      return toDomainFavorite(row);
    });
  }

  /** A new name, or new lines: the snapshot is the person's to edit. */
  retouch(userId: string, id: string, patch: { title?: string; items?: FavoriteLine[] }) {
    return Effect.gen({ self: this }, function* () {
      const existing = yield* this.db.query.favorite.findFirst({ where: { id, userId } });
      if (!existing) return yield* Effect.fail(new NotFoundException('favorite_not_found'));

      const items = patch.items ?? readLines(existing.items);
      const row = yield* Effect.map(
        this.db
          .update(tables.favorite)
          .set({
            title: patch.title ?? existing.title,
            items,
            totalKcal: Math.round(items.reduce((total, item) => total + item.kcal, 0)),
          })
          .where(eq(tables.favorite.id, id))
          .returning(),
        (rows) => requireRow(rows[0]),
      );
      return toDomainFavorite(row);
    });
  }

  unpin(userId: string, id: string) {
    return Effect.gen({ self: this }, function* () {
      const [deleted] = yield* this.db
        .delete(tables.favorite)
        .where(and(eq(tables.favorite.id, id), eq(tables.favorite.userId, userId)))
        .returning({ id: tables.favorite.id });
      if (!deleted) return yield* Effect.fail(new NotFoundException('favorite_not_found'));
    });
  }

  /** Counts one use, so what someone reaches for most rises to the top. */
  used(userId: string, id: string) {
    return Effect.gen({ self: this }, function* () {
      const [updated] = yield* this.db
        .update(tables.favorite)
        .set({ uses: sql`${tables.favorite.uses} + 1` })
        .where(and(eq(tables.favorite.id, id), eq(tables.favorite.userId, userId)))
        .returning({ id: tables.favorite.id });
      if (!updated) return yield* Effect.fail(new NotFoundException('favorite_not_found'));
    });
  }

  /**
   * What can be added to a meal without the model: the pinned foods first,
   * then what this person has eaten lately, one line per food.
   */
  foods(userId: string, query?: string) {
    return Effect.gen({ self: this }, function* () {
      const [pinned, recent] = yield* Effect.all(
        [
          this.db.query.favorite.findMany({
            where: { userId, kind: 'FOOD' },
            orderBy: { uses: 'desc', createdAt: 'desc' },
          }),
          this.db.query.mealItem.findMany({
            where: { meal: { userId }, ...(query === undefined ? {} : { name: { ilike: `%${query}%` } }) },
            orderBy: { meal: { eatenAt: 'desc' } },
            limit: RECENT_ITEMS,
          }),
        ],
        { concurrency: 'unbounded' },
      );

      const needle = query?.toLowerCase() ?? '';
      const found = new Map<string, FoodSuggestion>();

      for (const favorite of pinned) {
        const line = readLines(favorite.items)[0];
        if (line === undefined) continue;
        if (!line.name.toLowerCase().includes(needle)) continue;
        found.set(line.name.toLowerCase(), { ...line, favoriteId: favorite.id });
      }

      for (const item of recent) {
        const key = item.name.toLowerCase();
        if (found.has(key)) continue;
        found.set(key, {
          name: item.name,
          quantity: item.quantity,
          unit: item.unit,
          grams: item.grams,
          hidden: item.hidden,
          kcal: item.kcal,
          proteinG: item.proteinG,
          carbG: item.carbG,
          fatG: item.fatG,
          fiberG: item.fiberG,
          alcoholG: item.alcoholG,
          favoriteId: null,
        });
        if (found.size >= SUGGESTIONS) break;
      }

      return [...found.values()].slice(0, SUGGESTIONS);
    });
  }
}

function toDomainFavorite(row: typeof tables.favorite.$inferSelect): Favorite {
  return {
    id: row.id,
    kind: row.kind === 'MEAL' ? 'meal' : 'food',
    title: row.title,
    totalKcal: row.totalKcal,
    items: readLines(row.items),
    sourceMealId: row.sourceMealId,
    sourceItemId: row.sourceItemId,
  };
}

/** Written by an older shape of the snapshot: treat as nothing to reuse. */
function readLines(value: unknown): FavoriteLine[] {
  const parsed = favoriteLineSchema.array().safeParse(value);
  if (!parsed.success) return [];
  return parsed.data;
}
