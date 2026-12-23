import * as Context from 'effect/Context';
import type * as Effect from 'effect/Effect';
import type * as Option from 'effect/Option';
import type * as Stream from 'effect/Stream';

import type { PastMeal } from '../rules/habits.ts';
import type { Serving } from '../rules/meal.ts';
import type { PortionFix } from '../rules/portions.ts';
import type { Caller } from './Caller.ts';
import type { Estimated, Estimation, EstimationItem } from './Estimation.ts';
import type { AiFailure } from './Failure.ts';
import type { Written } from './Written.ts';

/** What this person taught the estimates: their journal as it is, newest first. The reader words it. */
export interface PersonalRecord {
  /** Their clock, which the hour of a meal is read on. */
  readonly timeZone: string;
  /** What they said was wrong, in their words: the latest 5. */
  readonly corrections: readonly string[];
  /** The latest 120 meals, however they were logged, lines in order. */
  readonly meals: readonly PastMeal[];
  /** The latest 60. */
  readonly fixes: readonly PortionFix[];
}

export interface TextRequest extends Caller {
  readonly text: string;
  readonly eatenAt: number;
  readonly record: PersonalRecord;
}

export interface PhotoRequest extends Caller {
  readonly image: Uint8Array;
  readonly mediaType: 'image/jpeg' | 'image/png' | 'image/webp';
  readonly eatenAt: number;
  readonly note?: string;
  /** What the depth sensor measured at the plate, when the phone has one. */
  readonly depth?: { readonly distanceCm: number; readonly frameWidthCm: number };
  readonly record: PersonalRecord;
}

export interface CorrectionRequest extends Caller {
  /** The meal as it stands: `toEstimation(meal)`. */
  readonly previous: Estimation;
  readonly correction: string;
  readonly eatenAt: number;
  readonly timeZone: string;
  /** The photo it was read from, a JPEG as every kept one is. */
  readonly image?: Uint8Array;
}

/** Says what is on a plate. Whether it was food at all is in the estimation: `notFood`. */
export class MealReader extends Context.Service<
  MealReader,
  {
    /** The answer already paid for by someone who asked the same, if any: a hit costs no analysis. */
    remembered(request: TextRequest): Effect.Effect<Option.Option<Estimated>>;
    /** Remembers its answer, unless it was no food. */
    text(request: TextRequest): Effect.Effect<Estimated, AiFailure>;
    /** Hands over each food as soon as it is written. */
    photo(request: PhotoRequest): Stream.Stream<Written<EstimationItem, Estimation>, AiFailure>;
    /** The foods a sentence adds to a meal; none when it names no food. */
    foods(request: TextRequest): Effect.Effect<Option.Option<readonly Serving[]>, AiFailure>;
    correction(request: CorrectionRequest): Effect.Effect<Estimated, AiFailure>;
  }
>()('@gloups/domain/Ai/MealReader') {}
