import { Effect, Layer } from 'effect';
import type { PhotoStorage } from '../../logging/application/photo-storage';
import { AccountFiles } from '../application/account-files';

export function accountFilesLayer(photos: PhotoStorage['Service']) {
  return Layer.succeed(
    AccountFiles,
    AccountFiles.of({ removeAll: (userId) => photos.removeAll(userId).pipe(Effect.orDie) }),
  );
}
