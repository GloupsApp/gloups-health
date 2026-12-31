import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Semaphore from "effect/Semaphore";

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

/**
 * Held while the photo of a plate is being kept for its meal, so that the page
 * it was confirmed on does not forget it meanwhile. One for the app: a meal is
 * asked for even once its page is gone.
 */
export const keeping = Semaphore.makeUnsafe(1);

/** Where the camera, the picker and what makes a photo smaller leave their files. */
export const ORIGINALS = [
  "Camera",
  "DepthCamera",
  "ImagePicker",
  "ImageManipulator",
] as const;

/** Empties these folders of the cache. */
export const forgetFolders = Effect.fnUntraced(function* (
  folders: readonly string[]
) {
  const files = yield* Files;
  const cache = yield* files.cache;

  yield* Effect.forEach(
    folders,
    (folder) => Effect.ignore(files.remove(`${cache}${folder}/`)),
    { concurrency: 1, discard: true }
  );
});

/**
 * No photo is being taken as the app starts: what is there is of an app closed
 * half way, or of a build that kept them all.
 */
export const forgetOriginals = forgetFolders(ORIGINALS).pipe(
  Effect.ignore,
  Layer.effectDiscard
);

/** The file of the photo of a meal, wherever it is kept. */
export const shotName = (mealId: string): string => `${mealId}.jpg`;
