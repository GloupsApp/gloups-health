import * as Context from 'effect/Context';
import type * as Effect from 'effect/Effect';
import type * as Option from 'effect/Option';

import type { Estimated } from './Estimation.ts';

/**
 * Answers shared by everyone who asks the same, so they get the same figure.
 * The key is a digest and names nobody.
 */
export class EstimateCache extends Context.Service<
  EstimateCache,
  {
    /** None too for a copy that no longer decodes as `Estimated`. */
    read(key: string): Effect.Effect<Option.Option<Estimated>>;
    /** Replaces the copy kept, which may be one that no longer decodes. */
    write(key: string, value: Estimated): Effect.Effect<void>;
  }
>()('@gloups/domain/Ai/EstimateCache') {}
