import { Effect, FileSystem, Layer, Path } from 'effect';
import { OfflineCatalog } from '../application/offline-catalog';
import { OfflineFileMissing } from '../domain/errors';
import type { OfflineCountry } from '../domain/offline-country';
import { decodeOfflineManifest, offlineFiles } from './offline-files';

/**
 * Each country's catalogue as one downloadable file, built by
 * scripts/build-offline-catalog. The phone opens it as a SQLite database and
 * never asks the server again.
 */
export function offlineCatalogLayer(directory: string) {
  return Layer.effect(
    OfflineCatalog,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;

      const openFile = (name: string, file: 'catalog' | 'delta') => {
        const target = path.resolve(directory, name);
        return fs.stat(target).pipe(
          Effect.as({ _tag: 'File' as const, path: target }),
          Effect.mapError(() => OfflineFileMissing.make({ file })),
        );
      };

      return OfflineCatalog.of({
        /** Written by the build alongside the file, so the two can never disagree. */
        manifest: (country: OfflineCountry) =>
          fs.readFileString(path.resolve(directory, offlineFiles(country).manifest)).pipe(
            Effect.flatMap(decodeOfflineManifest),
            Effect.mapError(() => OfflineFileMissing.make({ file: 'catalog' })),
          ),
        openCatalog: (country: OfflineCountry) => openFile(offlineFiles(country).catalog, 'catalog'),
        openDelta: (country: OfflineCountry) => openFile(offlineFiles(country).delta, 'delta'),
      });
    }),
  );
}
