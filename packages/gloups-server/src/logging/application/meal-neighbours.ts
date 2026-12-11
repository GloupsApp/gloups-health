import type { Estimation, FavoriteLine } from '@gloups/contracts';
import { Context, type Effect } from 'effect';
import type { QuotaState } from '../../shared/domain/quota';
import type { Language } from '../../shared/domain/language';
import type { UserId } from '../../shared/domain/user-id';
import type { MealUpstream } from '../domain/errors';
import type { StoredMeal } from '../domain/meal';

export interface MealImage {
  readonly base64: string;
  readonly mediaType: 'image/jpeg';
}

/** The analyses a person has left today. */
export class MealAllowance extends Context.Service<
  MealAllowance,
  {
    peek(userId: UserId): Effect.Effect<QuotaState, MealUpstream>;
    consume(userId: UserId, now: Date): Effect.Effect<QuotaState, MealUpstream>;
    release(userId: UserId, now: Date): Effect.Effect<void>;
  }
>()('@gloups/server/logging/application/meal-neighbours/MealAllowance') {}

/** Asks the model about food. */
export class MealEstimator extends Context.Service<
  MealEstimator,
  {
    /** Answers the foods in a sentence, or null when it names none. */
    foods(
      userId: UserId,
      text: string,
      eatenAt: Date,
      language: Language,
    ): Effect.Effect<FavoriteLine[] | null, MealUpstream>;
    correction(
      meal: StoredMeal,
      text: string,
      userId: UserId,
      image: MealImage | undefined,
      language: Language,
    ): Effect.Effect<Estimation, MealUpstream>;
  }
>()('@gloups/server/logging/application/meal-neighbours/MealEstimator') {}

/** The pictures of the journal. */
export class MealPhotos extends Context.Service<
  MealPhotos,
  {
    /** The plate itself, or undefined when it cannot be read: the meal stands without it. */
    read(key: string): Effect.Effect<MealImage | undefined>;
    remove(key: string): Effect.Effect<void>;
  }
>()('@gloups/server/logging/application/meal-neighbours/MealPhotos') {}
