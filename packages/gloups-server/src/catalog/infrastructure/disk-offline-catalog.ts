import { withDefault } from '@gloups/contracts';
import { Effect, FileSystem, Layer, Path, Schema } from 'effect';
import { OfflineCatalog } from '../application/offline-catalog';
import { OfflineFileMissing } from '../domain/errors';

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

const FILE = 'catalog-fr.sqlite.gz';
const DELTA = 'catalog-fr.delta.json.gz';
const MANIFEST = 'catalog-fr.json';

/**
 * The French catalogue as one downloadable file, built by scripts/build-offline-catalog.
 * The phone opens it as a SQLite database and never asks the server again.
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

      return OfflineCatalog.of({
        /** Written by the build alongside the file, so the two can never disagree. */
        manifest: fs.readFileString(path.resolve(directory, MANIFEST)).pipe(
          Effect.flatMap(decodeManifest),
          Effect.mapError(() => new OfflineFileMissing({ file: 'catalog' })),
        ),
        catalogPath: existingPath(FILE, 'catalog'),
        deltaPath: existingPath(DELTA, 'delta'),
      });
    }),
  );
}
