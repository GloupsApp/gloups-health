import {
  favoriteLineSchema,
  type Favorite,
  type FavoriteLine,
  list,
  safeParse,
} from '@gloups/contracts';
import { and, eq, sql } from 'drizzle-orm';
import { Array as Arr, Effect, Layer } from 'effect';
import { Database } from '../../db/database';
import { requireRow } from '../../db/rows';
import * as tables from '../../db/schema';
import type { UserId } from '../../shared/domain/user-id';
import { FavoriteStore } from '../application/favorite-store';
import { RECENT_ITEMS, type FavoriteId, type NewFavorite } from '../domain/favorite';

function toDomainFavorite(row: typeof tables.favorite.$inferSelect): Favorite {
  return {
    id: row.id,
    kind: row.kind === 'meal' ? 'meal' : 'food',
    title: row.title,
    totalKcal: row.totalKcal,
    items: readLines(row.items),
    sourceMealId: row.sourceMealId,
    sourceItemId: row.sourceItemId,
  };
}

/** Written by an older shape of the snapshot: treat as nothing to reuse. */
function readLines(value: unknown): FavoriteLine[] {
  const parsed = safeParse(list(favoriteLineSchema), value);
  if (!parsed.success) return [];
  return parsed.data;
}

export const favoriteStoreLayer = Layer.effect(
  FavoriteStore,
  Effect.gen(function* () {
    const db = yield* Database;

    const owned = (userId: UserId, id: FavoriteId) =>
      and(eq(tables.favorite.id, id), eq(tables.favorite.userId, userId));

    const list = (userId: UserId) =>
      db.query.favorite
        .findMany({ where: { userId }, orderBy: { uses: 'desc', createdAt: 'desc' } })
        .pipe(
          Effect.map((rows) => Arr.map(rows, toDomainFavorite)),
          Effect.orDie,
        );

    const meal = (userId: UserId, mealId: string) =>
      db.query.meal
        .findFirst({
          where: { id: mealId, userId },
          with: { items: { orderBy: { position: 'asc' } } },
        })
        .pipe(Effect.orDie);

    const add = (userId: UserId, favorite: NewFavorite) =>
      db
        .insert(tables.favorite)
        .values({ userId, ...favorite })
        .returning()
        .pipe(
          Effect.map(([row]) => toDomainFavorite(requireRow(row))),
          Effect.orDie,
        );

    const find = (userId: UserId, id: FavoriteId) =>
      db.query.favorite.findFirst({ where: { id, userId } }).pipe(
        Effect.map((row) => (row === undefined ? undefined : toDomainFavorite(row))),
        Effect.orDie,
      );

    const update = (
      userId: UserId,
      id: FavoriteId,
      patch: { title: string; items: readonly FavoriteLine[]; totalKcal: number },
    ) =>
      db
        .update(tables.favorite)
        .set(patch)
        .where(owned(userId, id))
        .returning()
        .pipe(
          Effect.map(([row]) => toDomainFavorite(requireRow(row))),
          Effect.orDie,
        );

    const remove = (userId: UserId, id: FavoriteId) =>
      db
        .delete(tables.favorite)
        .where(owned(userId, id))
        .returning({ id: tables.favorite.id })
        .pipe(
          Effect.map((rows) => rows.length > 0),
          Effect.orDie,
        );

    const countUse = (userId: UserId, id: FavoriteId) =>
      db
        .update(tables.favorite)
        .set({ uses: sql`${tables.favorite.uses} + 1` })
        .where(owned(userId, id))
        .returning({ id: tables.favorite.id })
        .pipe(
          Effect.map((rows) => rows.length > 0),
          Effect.orDie,
        );

    const pinnedFoods = (userId: UserId) =>
      db.query.favorite
        .findMany({
          where: { userId, kind: 'food' },
          orderBy: { uses: 'desc', createdAt: 'desc' },
        })
        .pipe(
          Effect.map((rows) => Arr.map(rows, toDomainFavorite)),
          Effect.orDie,
        );

    const recentLines = (userId: UserId, query: string | undefined) =>
      db.query.mealItem
        .findMany({
          where: { meal: { userId }, ...(query === undefined ? {} : { name: { ilike: `%${query}%` } }) },
          orderBy: { meal: { eatenAt: 'desc' } },
          limit: RECENT_ITEMS,
        })
        .pipe(Effect.orDie);

    return FavoriteStore.of({
      list,
      meal,
      add,
      find,
      update,
      remove,
      countUse,
      pinnedFoods,
      recentLines,
    });
  }),
);
