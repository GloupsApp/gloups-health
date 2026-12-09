import { withDefault } from '@gloups/contracts';
import { Effect, FileSystem, Layer, Path, Schema } from 'effect';
import { OfflineCatalog } from '../application/offline-catalog';
import { OfflineFileMissing } from '../domain/errors';
import type { OfflineCountry } from '../domain/offline-country';
import { offlineFiles } from './offline-files';

const offlineManifestSchema = Schema.Struct({
  /** Changes whenever a new catalogue is built; the phone compares it to its own. */
  version: Schema.String,
  products: Schema.Finite,
  bytes: Schema.Finite,
  /** The size once inflated, which is what a phone writes to disk. */
  plainBytes: Schema.optionalKey(Schema.Finite),
  country: Schema.String,
  /** What changed since the build before, for a phone that holds that one. */
  delta: withDefault(Schema.NullOr(Schema.Struct({ from: Schema.String, bytes: Schema.Finite })), null),
});

const decodeManifest = Schema.decodeEffect(Schema.fromJsonString(offlineManifestSchema));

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

      const existingPath = (name: string, file: 'catalog' | 'delta') => {
        const target = path.resolve(directory, name);
        return fs.stat(target).pipe(
          Effect.as(target),
          Effect.mapError(() => new OfflineFileMissing({ file })),
        );
      };

      const catalogPath = (country: OfflineCountry) => existingPath(offlineFiles(country).catalog, 'catalog');
      const deltaPath = (country: OfflineCountry) => existingPath(offlineFiles(country).delta, 'delta');

      return OfflineCatalog.of({
        /** Written by the build alongside the file, so the two can never disagree. */
        manifest: (country: OfflineCountry) =>
          fs.readFileString(path.resolve(directory, offlineFiles(country).manifest)).pipe(
            Effect.flatMap(decodeManifest),
            Effect.mapError(() => new OfflineFileMissing({ file: 'catalog' })),
          ),
        catalogPath,
        deltaPath,
        openCatalog: (country: OfflineCountry) =>
          catalogPath(country).pipe(Effect.map((filePath) => ({ _tag: 'File' as const, path: filePath }))),
        openDelta: (country: OfflineCountry) =>
          deltaPath(country).pipe(Effect.map((filePath) => ({ _tag: 'File' as const, path: filePath }))),
      });
    }),
  );
}
