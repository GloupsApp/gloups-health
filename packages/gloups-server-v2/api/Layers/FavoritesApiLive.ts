import { Effect, Option } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import {
  reviseFavorite,
  snapshotFavorite,
  suggestFoods,
} from "../../core/favorites/Favorites";
import { FavoritesRepository } from "../../persistence/Services/FavoritesRepository";
import { CurrentUser } from "../Definitions/AccessToken";
import { notFound } from "../Definitions/ApiErrors";
import { AppApi } from "../Definitions/AppApi";
import { handleStorageFailure } from "./StorageFailures";

const RECENT_ITEMS = 300;
const missingFavorite = notFound("favorite_not_found");

export const FavoritesApiLive = HttpApiBuilder.group(
  AppApi,
  "favorites",
  (handlers) =>
    Effect.gen(function* FavoritesApiLive() {
      const repository = yield* FavoritesRepository;

      return handlers
        .handle("list", () =>
          CurrentUser.use((userId) => repository.list(userId)).pipe(
            handleStorageFailure
          )
        )
        .handle("pin", ({ payload }) =>
          Effect.gen(function* FavoritesApiLive() {
            const userId = yield* CurrentUser;

            const meal = yield* repository.findSourceMeal(
              userId,
              payload.mealId
            );

            if (Option.isNone(meal)) {
              return yield* Effect.fail(notFound("meal_not_found"));
            }

            const snapshot = snapshotFavorite(meal.value, payload.itemId);

            if (Option.isNone(snapshot)) {
              return yield* Effect.fail(notFound("item_not_found"));
            }

            return yield* repository.create(userId, snapshot.value);
          }).pipe(handleStorageFailure)
        )
        .handle("retouch", ({ params: { id }, payload }) =>
          Effect.gen(function* FavoritesApiLive() {
            const userId = yield* CurrentUser;

            const updated = yield* repository.revise(userId, id, (existing) =>
              reviseFavorite(existing, payload)
            );

            if (Option.isNone(updated)) {
              return yield* Effect.fail(missingFavorite);
            }

            return updated.value;
          }).pipe(handleStorageFailure)
        )
        .handle("used", ({ params: { id } }) =>
          CurrentUser.use((userId) => repository.recordUse(userId, id)).pipe(
            Effect.filterOrFail(
              (updated) => updated,
              () => missingFavorite
            ),
            Effect.asVoid,
            handleStorageFailure
          )
        )
        .handle("unpin", ({ params: { id } }) =>
          CurrentUser.use((userId) => repository.remove(userId, id)).pipe(
            Effect.filterOrFail(
              (deleted) => deleted,
              () => missingFavorite
            ),
            Effect.asVoid,
            handleStorageFailure
          )
        )
        .handle("foods", ({ query: { q } }) =>
          Effect.gen(function* FavoritesApiLive() {
            const userId = yield* CurrentUser;
            const needle = q?.[0]?.trim() ?? "";
            const query = needle.length < 2 ? undefined : needle;

            const [pinned, recent] = yield* Effect.all(
              [
                repository.list(userId, "food"),
                repository.recentFoods(userId, query, RECENT_ITEMS),
              ],
              { concurrency: "unbounded" }
            );

            return suggestFoods(pinned, recent, query);
          }).pipe(handleStorageFailure)
        );
    })
);
