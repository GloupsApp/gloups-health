import { Context } from "effect";
import type { Effect, Option } from "effect";

import type { UserId } from "../../core/auth/UserId";
import type {
  Favorite,
  FavoriteId,
  FavoriteLine,
  FavoriteRevision,
  FavoriteSnapshot,
  FavoriteSourceMeal,
  MealId,
} from "../../core/favorites/Favorite";
import type { PersistenceError } from "../Errors/PersistenceError";

type Query<A> = Effect.Effect<A, PersistenceError>;

export interface FavoritesRepositoryService {
  readonly list: (
    userId: UserId,
    kind?: Favorite["kind"]
  ) => Query<readonly Favorite[]>;
  readonly findSourceMeal: (
    userId: UserId,
    mealId: MealId
  ) => Query<Option.Option<FavoriteSourceMeal>>;
  readonly create: (
    userId: UserId,
    snapshot: FavoriteSnapshot
  ) => Query<Favorite>;
  readonly revise: (
    userId: UserId,
    id: FavoriteId,
    revise: (existing: Favorite) => FavoriteRevision
  ) => Query<Option.Option<Favorite>>;
  readonly remove: (userId: UserId, id: FavoriteId) => Query<boolean>;
  readonly recordUse: (userId: UserId, id: FavoriteId) => Query<boolean>;
  readonly recentFoods: (
    userId: UserId,
    query: string | undefined,
    limit: number
  ) => Query<readonly FavoriteLine[]>;
}

export class FavoritesRepository extends Context.Service<
  FavoritesRepository,
  FavoritesRepositoryService
>()("mioum/FavoritesRepository") {}
