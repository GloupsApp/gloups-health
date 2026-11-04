import { Context, Data, type Effect } from 'effect';
import type { Favorite, FavoriteLine } from './Favorite';

export type FavoriteSnapshot = Omit<Favorite, 'id'>;
export type FavoriteRevision = Pick<Favorite, 'title' | 'items' | 'totalKcal'>;

interface SourceMeal {
  readonly id: string;
  readonly title: string;
  readonly items: readonly { readonly id: string; readonly line: FavoriteLine }[];
}

export class FavoritesPersistenceError extends Data.TaggedError('FavoritesPersistenceError')<{
  readonly cause: unknown;
}> {}

type Query<A> = Effect.Effect<A, FavoritesPersistenceError>;

export interface FavoritesRepository {
  readonly list: (userId: string, kind?: Favorite['kind']) => Query<readonly Favorite[]>;
  readonly findSourceMeal: (userId: string, mealId: string) => Query<SourceMeal | undefined>;
  readonly create: (userId: string, snapshot: FavoriteSnapshot) => Query<Favorite>;
  readonly revise: (
    userId: string,
    id: string,
    revise: (existing: Favorite) => FavoriteRevision,
  ) => Query<Favorite | undefined>;
  readonly remove: (userId: string, id: string) => Query<boolean>;
  readonly recordUse: (userId: string, id: string) => Query<boolean>;
  readonly recentFoods: (userId: string, query: string | undefined, limit: number) => Query<readonly FavoriteLine[]>;
}

export const FavoritesRepository = Context.Service<FavoritesRepository>('mioum/FavoritesRepository');
