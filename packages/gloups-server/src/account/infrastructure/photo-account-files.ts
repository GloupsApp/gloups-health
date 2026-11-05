import { Effect, Layer } from 'effect';
import { PhotoStorage } from '../../logging/application/photo-storage';
import { AccountFiles } from '../application/account-files';

export const accountFilesLayer = Layer.effect(
  AccountFiles,
  Effect.gen(function* () {
    const photos = yield* PhotoStorage;
    return AccountFiles.of({ removeAll: (userId) => photos.removeAll(userId).pipe(Effect.orDie) });
  }),
);
