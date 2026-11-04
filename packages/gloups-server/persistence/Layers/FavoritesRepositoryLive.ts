import { and, eq, sql } from 'drizzle-orm';
import { Effect, Layer, Option, Schema } from 'effect';
import {
  FavoriteLines,
  type Favorite,
  type FavoriteLine,
  type FavoriteRevision,
  type FavoriteSnapshot,
} from '../../core/favorites/Favorite';
import { Database } from '../../src/db/database';
import { requireRow } from '../../src/db/rows';
import { favorite } from '../../src/db/schema';
import { FavoritesPersistenceError, FavoritesRepository } from '../Services/FavoritesRepository';

type FavoriteRow = typeof favorite.$inferSelect;

const storedKind = { meal: 'MEAL', food: 'FOOD' } satisfies Record<Favorite['kind'], FavoriteRow['kind']>;
const decodeLines = Schema.decodeUnknownOption(FavoriteLines);
const queryError = Effect.mapError((cause: unknown) => new FavoritesPersistenceError({ cause }));

function toFavorite(row: FavoriteRow): Favorite {
  return {
    id: row.id,
    kind: row.kind === 'MEAL' ? 'meal' : 'food',
    title: row.title,
    totalKcal: row.totalKcal,
    items: Option.getOrElse(decodeLines(row.items), () => []),
    sourceMealId: row.sourceMealId,
    sourceItemId: row.sourceItemId,
  };
}

function toFavoriteLine(item: FavoriteLine): FavoriteLine {
  return {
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
  };
}

function ownedFavorite(userId: string, id: string) {
  return and(eq(favorite.id, id), eq(favorite.userId, userId));
}

export const FavoritesRepositoryLive = Layer.effect(
  FavoritesRepository,
  Effect.gen(function* () {
    const db = yield* Database;

    const list = Effect.fn('FavoritesRepository.list')(
      function* (userId: string, kind?: Favorite['kind']) {
        const rows = yield* db.query.favorite.findMany({
          where: kind === undefined ? { userId } : { userId, kind: storedKind[kind] },
          orderBy: { uses: 'desc', createdAt: 'desc' },
        });
        return rows.map(toFavorite);
      },
      queryError,
    );

    const findSourceMeal = Effect.fn('FavoritesRepository.findSourceMeal')(
      function* (userId: string, mealId: string) {
        const meal = yield* db.query.meal.findFirst({
          where: { id: mealId, userId },
          with: { items: { orderBy: { position: 'asc' } } },
        });
        if (meal === undefined) return Option.none();

        return Option.some({
          id: meal.id,
          title: meal.title,
          items: meal.items.map((item) => ({ id: item.id, line: toFavoriteLine(item) })),
        });
      },
      queryError,
    );

    const create = Effect.fn('FavoritesRepository.create')(
      function* (userId: string, snapshot: FavoriteSnapshot) {
        const [row] = yield* db
          .insert(favorite)
          .values({ ...snapshot, userId, kind: storedKind[snapshot.kind] })
          .returning();
        return toFavorite(requireRow(row));
      },
      queryError,
    );

    const revise = Effect.fn('FavoritesRepository.revise')(
      (userId: string, id: string, apply: (existing: Favorite) => FavoriteRevision) =>
        db.transaction((tx) =>
          Effect.gen(function* () {
            const where = ownedFavorite(userId, id);
            const [existing] = yield* tx.select().from(favorite).where(where).for('update');
            if (existing === undefined) return Option.none();

            const [updated] = yield* tx.update(favorite).set(apply(toFavorite(existing))).where(where).returning();
            return Option.some(toFavorite(requireRow(updated)));
          }),
        ),
      queryError,
    );

    const remove = Effect.fn('FavoritesRepository.remove')(
      function* (userId: string, id: string) {
        const [deleted] = yield* db.delete(favorite).where(ownedFavorite(userId, id)).returning({ id: favorite.id });
        return deleted !== undefined;
      },
      queryError,
    );

    const recordUse = Effect.fn('FavoritesRepository.recordUse')(
      function* (userId: string, id: string) {
        const [updated] = yield* db
          .update(favorite)
          .set({ uses: sql`${favorite.uses} + 1` })
          .where(ownedFavorite(userId, id))
          .returning({ id: favorite.id });
        return updated !== undefined;
      },
      queryError,
    );

    const recentFoods = Effect.fn('FavoritesRepository.recentFoods')(
      function* (userId: string, query: string | undefined, limit: number) {
        const rows = yield* db.query.mealItem.findMany({
          where: { meal: { userId }, ...(query === undefined ? {} : { name: { ilike: `%${query}%` } }) },
          orderBy: { meal: { eatenAt: 'desc' } },
          limit,
        });
        return rows.map(toFavoriteLine);
      },
      queryError,
    );

    return { list, findSourceMeal, create, revise, remove, recordUse, recentFoods };
  }),
);
