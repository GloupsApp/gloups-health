import { Effect, Layer } from 'effect';
import type { PhotoStorageService } from '../../logging/infrastructure/analysis/photo-storage.service';
import { AccountFiles } from '../application/account-files';

export function accountFilesLayer(photos: PhotoStorageService) {
  return Layer.succeed(
    AccountFiles,
    AccountFiles.of({ removeAll: (userId) => photos.removeAll(userId).pipe(Effect.orDie) }),
  );
}
