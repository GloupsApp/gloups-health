import type { Estimation, EstimationItem, Meal } from '@gloups/contracts';
import { Context, type Effect } from 'effect';
import type { Language } from '../../shared/domain/language';
import type { UserId } from '../../shared/domain/user-id';
import type { MealUpstream } from '../domain/errors';

/** Everything personal that reaches the prompt, and so the cache key. */
export interface PersonalContext {
  readonly corrections: string[];
  readonly habits: string;
  /** The portions this person keeps putting right, in their own numbers. */
  readonly portions: string;
  /** The person's clock, which the model reads the hour on. */
  readonly timeZone: string;
}

export interface EstimateRecord {
  readonly estimation: Estimation;
  /** Which model answered. */
  readonly model: string;
}

export interface TextRequest {
  readonly userId: UserId;
  readonly text: string;
  readonly eatenAt: Date;
  readonly source: 'text' | 'voice';
  /** What the phone called this send, so replaying it returns the same meal. */
  readonly requestId?: string;
  /** What the person reads, so the foods are named in it. */
  readonly language: Language;
}

export interface PhotoRequest {
  readonly userId: UserId;
  readonly image: Buffer;
  readonly mediaType: 'image/jpeg' | 'image/png' | 'image/webp';
  readonly eatenAt: Date;
  readonly note?: string;
  /** What the depth sensor measured at the plate, when the phone has one. */
  readonly depth?: { distanceCm: number; frameWidthCm: number };
  /** What the phone called this send, so replaying it returns the same meal. */
  readonly requestId?: string;
  /** What the person reads, so the foods are named in it. */
  readonly language: Language;
}

/** Answers already paid for. Shared between people, so the language is part of the key. */
export class EstimationCache extends Context.Service<
  EstimationCache,
  {
    textKey(text: string, hour: number, context: PersonalContext, language: Language): Effect.Effect<string>;
    photoKey(request: PhotoRequest): Effect.Effect<string>;
    /** A hit is only a hit if it still parses. */
    read(key: string): Effect.Effect<EstimateRecord | null>;
    write(key: string, record: EstimateRecord): Effect.Effect<void>;
  }
>()('@gloups/server/logging/application/estimations/EstimationCache') {}

/** What this person has already taught the model. */
export class PersonalContexts extends Context.Service<
  PersonalContexts,
  {
    /** Given a sentence, the habits its words point at; given none, the plates that come back most. */
    read(userId: UserId, text?: string): Effect.Effect<PersonalContext>;
  }
>()('@gloups/server/logging/application/estimations/PersonalContexts') {}

/** Asks the model what is on the plate. */
export class EstimationWriter extends Context.Service<
  EstimationWriter,
  {
    text(request: TextRequest, context: PersonalContext): Effect.Effect<EstimateRecord, MealUpstream>;
    /**
     * Hands over each food the moment the model finishes writing it. The partial
     * items are for display only: the meal stored comes from the final answer.
     */
    photo(
      request: PhotoRequest,
      context: PersonalContext,
      onItem: (item: EstimationItem) => Effect.Effect<void>,
    ): Effect.Effect<EstimateRecord, MealUpstream>;
  }
>()('@gloups/server/logging/application/estimations/EstimationWriter') {}

/** A saved meal, and whether a twin send with the same request id had already made it. */
export interface SavedMeal {
  readonly meal: Meal;
  readonly replayed: boolean;
}

/** Turns an answer into a meal of the journal. */
export class EstimatedMeals extends Context.Service<
  EstimatedMeals,
  {
    saveText(request: TextRequest, record: EstimateRecord): Effect.Effect<SavedMeal>;
    /** Keeps the photo with the meal, and never a photo without one. */
    savePhoto(request: PhotoRequest, record: EstimateRecord): Effect.Effect<SavedMeal>;
  }
>()('@gloups/server/logging/application/estimations/EstimatedMeals') {}
