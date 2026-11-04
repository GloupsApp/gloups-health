import { Context, Data, type Effect, type Option } from 'effect';
import type {
  Favorite,
  FavoriteLine,
  FavoriteRevision,
  FavoriteSnapshot,
  FavoriteSourceMeal,
} from '../../core/favorites/Favorite';

export class FavoritesPersistenceError extends Data.TaggedError('FavoritesPersistenceError')<{
  readonly cause: unknown;
}> {}

type Query<A> = Effect.Effect<A, FavoritesPersistenceError>;

export interface FavoritesRepositoryService {
  readonly list: (userId: string, kind?: Favorite['kind']) => Query<readonly Favorite[]>;
  readonly findSourceMeal: (userId: string, mealId: string) => Query<Option.Option<FavoriteSourceMeal>>;
  readonly create: (userId: string, snapshot: FavoriteSnapshot) => Query<Favorite>;
  readonly revise: (
    userId: string,
    id: string,
    revise: (existing: Favorite) => FavoriteRevision,
  ) => Query<Option.Option<Favorite>>;
  readonly remove: (userId: string, id: string) => Query<boolean>;
  readonly recordUse: (userId: string, id: string) => Query<boolean>;
  readonly recentFoods: (userId: string, query: string | undefined, limit: number) => Query<readonly FavoriteLine[]>;
}

export class FavoritesRepository extends Context.Service<FavoritesRepository, FavoritesRepositoryService>()(
  'mioum/FavoritesRepository',
) {}
