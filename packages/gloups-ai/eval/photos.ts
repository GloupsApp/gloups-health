/** Where the photo of a dish waits once it is fetched. They stay out of git. */
import { Effect, Path } from 'effect';

export const photosFolder = Effect.gen(function* () {
  const path = yield* Path.Path;
  return path.join(import.meta.dir, 'photos');
});

export const photoOf = Effect.fnUntraced(function* (dish: string) {
  const path = yield* Path.Path;
  const folder = yield* photosFolder;
  return path.join(folder, `${dish}.png`);
});
