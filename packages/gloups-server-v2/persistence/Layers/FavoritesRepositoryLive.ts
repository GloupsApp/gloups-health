import { PgClient } from "@effect/sql-pg";
import { Effect, Layer, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";

import { UserId } from "../../core/auth/UserId";
import {
  Favorite,
  FavoriteId,
  FavoriteKind,
  FavoriteLine,
  FavoriteLines,
  FavoriteRevision,
  FavoriteSnapshot,
  FavoriteSourceMeal,
  MealId,
} from "../../core/favorites/Favorite";
import { PersistenceError } from "../Errors/PersistenceError";
import { FavoritesRepository } from "../Services/FavoritesRepository";

const FavoriteRow = Favorite.mapFields((fields) => ({
  ...fields,
  items: Schema.Unknown,
  kind: Schema.Literals(["MEAL", "FOOD"]),
}));

const OwnedFavorite = Schema.Struct({ id: FavoriteId, userId: UserId });
const storedKind = { food: "FOOD", meal: "MEAL" };
const decodeLines = Schema.decodeUnknownOption(FavoriteLines);

const queryError = Effect.mapError(
  (cause: unknown) => new PersistenceError({ cause })
);

function toFavorite(row: typeof FavoriteRow.Type): Favorite {
  return {
    ...row,
    items: Option.getOrElse(decodeLines(row.items), () => []),
    kind: row.kind === "MEAL" ? "meal" : "food",
  };
}

export const FavoritesRepositoryLive = Layer.effect(
  FavoritesRepository,
  Effect.gen(function* FavoritesRepositoryLive() {
    const sql = yield* PgClient.PgClient;
    const favoriteFields = sql`"id", "kind", "title", "items", "totalKcal", "sourceMealId", "sourceItemId"`;

    const lineFields = sql`
      i."name", i."quantity", i."unit", i."grams", i."hidden", i."kcal",
      i."proteinG", i."carbG", i."fatG", i."fiberG", i."alcoholG"
    `;

    const list = SqlSchema.findAll({
      Request: Schema.Struct({
        kind: Schema.optional(FavoriteKind),
        userId: UserId,
      }),
      Result: FavoriteRow,
      execute: ({ userId, kind }) => sql`
        SELECT ${favoriteFields}
        FROM "Favorite"
        WHERE "userId" = ${userId} ${kind === undefined ? sql`` : sql`AND "kind" = ${storedKind[kind]}`}
        ORDER BY "uses" DESC, "createdAt" DESC
      `,
    });

    const findSourceMeal = SqlSchema.findOneOption({
      Request: Schema.Struct({ mealId: MealId, userId: UserId }),
      Result: FavoriteSourceMeal,
      execute: ({ userId, mealId }) => sql`
        SELECT m."id", m."title", COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object('id', line."id", 'line', to_jsonb(line) - 'id' - 'position')
            ORDER BY line."position"
          )
          FROM (
            SELECT i."id", i."position", ${lineFields}
            FROM "MealItem" i
            WHERE i."mealId" = m."id"
          ) line
        ), '[]'::jsonb) AS "items"
        FROM "Meal" m
        WHERE m."id" = ${mealId} AND m."userId" = ${userId}
      `,
    });

    const create = SqlSchema.findOne({
      Request: Schema.Struct({ snapshot: FavoriteSnapshot, userId: UserId }),
      Result: FavoriteRow,
      execute: ({ userId, snapshot }) => sql`
        INSERT INTO "Favorite"
          ("id", "userId", "kind", "title", "items", "totalKcal", "sourceMealId", "sourceItemId")
        VALUES (
          ${crypto.randomUUID()}, ${userId}, ${storedKind[snapshot.kind]}, ${snapshot.title},
          ${sql.json(snapshot.items)}, ${snapshot.totalKcal}, ${snapshot.sourceMealId}, ${snapshot.sourceItemId}
        )
        RETURNING ${favoriteFields}
      `,
    });

    const lock = SqlSchema.findOneOption({
      Request: OwnedFavorite,
      Result: FavoriteRow,
      execute: ({ id, userId }) => sql`
        SELECT ${favoriteFields} FROM "Favorite"
        WHERE "id" = ${id} AND "userId" = ${userId}
        FOR UPDATE
      `,
    });

    const update = SqlSchema.findOne({
      Request: OwnedFavorite.mapFields((fields) => ({
        ...fields,
        revision: FavoriteRevision,
      })),
      Result: FavoriteRow,
      execute: ({ id, userId, revision }) => sql`
        UPDATE "Favorite"
        SET "title" = ${revision.title}, "items" = ${sql.json(revision.items)}, "totalKcal" = ${revision.totalKcal}
        WHERE "id" = ${id} AND "userId" = ${userId}
        RETURNING ${favoriteFields}
      `,
    });

    const recentFoods = SqlSchema.findAll({
      Request: Schema.Struct({
        limit: Schema.Natural,
        query: Schema.optional(Schema.String),
        userId: UserId,
      }),
      Result: FavoriteLine,
      execute: ({ userId, query, limit }) => sql`
        SELECT ${lineFields}
        FROM "MealItem" i JOIN "Meal" m ON i."mealId" = m."id"
        WHERE m."userId" = ${userId} ${query === undefined ? sql`` : sql`AND i."name" ILIKE ${`%${query}%`}`}
        ORDER BY m."eatenAt" DESC
        LIMIT ${limit}
      `,
    });

    return FavoritesRepository.of({
      create: (userId, snapshot) =>
        create({ userId, snapshot }).pipe(Effect.map(toFavorite), queryError),
      findSourceMeal: (userId, mealId) =>
        findSourceMeal({ userId, mealId }).pipe(queryError),
      list: (userId, kind) =>
        list({ userId, kind }).pipe(
          Effect.map((rows) => rows.map(toFavorite)),
          queryError
        ),
      recentFoods: (userId, query, limit) =>
        recentFoods({ userId, query, limit }).pipe(queryError),
      recordUse: (userId, id) =>
        sql`
        UPDATE "Favorite" SET "uses" = "uses" + 1
        WHERE "id" = ${id} AND "userId" = ${userId} RETURNING "id"
      `.pipe(
          Effect.map((rows) => rows.length !== 0),
          queryError
        ),
      remove: (userId, id) =>
        sql`
        DELETE FROM "Favorite" WHERE "id" = ${id} AND "userId" = ${userId} RETURNING "id"
      `.pipe(
          Effect.map((rows) => rows.length !== 0),
          queryError
        ),
      revise: (userId, id, apply) =>
        sql
          .withTransaction(
            Effect.gen(function* () {
              const current = yield* lock({ id, userId });
              if (Option.isNone(current)) {
                return Option.none();
              }
              const updated = yield* update({
                id,
                userId,
                revision: apply(toFavorite(current.value)),
              });
              return Option.some(toFavorite(updated));
            })
          )
          .pipe(queryError),
    });
  })
);
