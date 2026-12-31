import { PhotoStore } from '@gloups/domain/PhotoStore.external';
import { Effect } from 'effect';
import { Photos } from './Photos.ts';

/** What the health journal asks of the photos. */
export const PhotoStoreLive = PhotoStore.toLayer(
  Effect.gen(function* () {
    const photos = yield* Photos;
    return {
      read: ({ key }) => photos.read(key),
      remove: ({ keys }) => photos.remove(keys),
      removeAll: ({ person }) => photos.removeAll(person),
    };
  }),
);
