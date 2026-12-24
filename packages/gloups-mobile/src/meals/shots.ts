import * as Effect from "effect/Effect";

import { Files } from "#native/services/Files";

/** The folder of the cache for the pictures taken here. Signing out empties it. */
export const SHOTS = "plates";

/**
 * Where the last picture taken is looked at while it is read, by the name of
 * its meal. The outbox frees its own copy as soon as the server has it.
 */
export const shotsFolder = Effect.gen(function* () {
  const { cache } = yield* Files;

  return `${yield* cache}${SHOTS}/`;
});

/** The file of the photo of a meal, wherever it is kept. */
export const shotName = (mealId: string): string => `${mealId}.jpg`;
