import type * as Cloudflare from '@alchemy.run/cloudflare';
import { withDefault } from '@gloups/contracts';
import { type BaseRuntimeContext, RuntimeContext } from 'alchemy/RuntimeContext';
import { Effect, Layer, Schema } from 'effect';
import { OfflineCatalog } from '../application/offline-catalog';
import { OfflineFileMissing } from '../domain/errors';
import type { OfflineCountry } from '../domain/offline-country';
import { offlineFiles } from './offline-files';

const runtimeContext = {} as BaseRuntimeContext;

const offlineManifestSchema = Schema.Struct({
  version: Schema.String,
  products: Schema.Finite,
  bytes: Schema.Finite,
  plainBytes: Schema.optionalKey(Schema.Finite),
  country: Schema.String,
  delta: withDefault(Schema.NullOr(Schema.Struct({ from: Schema.String, bytes: Schema.Finite })), null),
});

const decodeManifest = Schema.decodeEffect(Schema.fromJsonString(offlineManifestSchema));

function keyFor(name: string) {
  return `offline/${name}`;
}

/**
 * R2-backed offline catalogue reader. Manifests and gzipped SQLite/delta files
 * live under `offline/` in the EU catalog bucket and stream straight to phones.
 */
export function r2OfflineCatalogLayer(bucket: Cloudflare.R2.ReadWriteBucketClient) {
  const openObject = (name: string, file: 'catalog' | 'delta') =>
    bucket.get(keyFor(name)).pipe(
      Effect.provideService(RuntimeContext, runtimeContext),
      Effect.mapError(() => new OfflineFileMissing({ file })),
      Effect.flatMap((object) =>
        object === null
          ? Effect.fail(new OfflineFileMissing({ file }))
          : Effect.succeed({ _tag: 'Stream' as const, stream: object.body, contentLength: object.size }),
      ),
    );

  return Layer.succeed(
    OfflineCatalog,
    OfflineCatalog.of({
      manifest: (country: OfflineCountry) =>
        bucket.get(keyFor(offlineFiles(country).manifest)).pipe(
          Effect.provideService(RuntimeContext, runtimeContext),
          Effect.mapError(() => new OfflineFileMissing({ file: 'catalog' })),
          Effect.flatMap((object) =>
            object === null
              ? Effect.fail(new OfflineFileMissing({ file: 'catalog' }))
              : object.text().pipe(Effect.mapError(() => new OfflineFileMissing({ file: 'catalog' }))),
          ),
          Effect.flatMap(decodeManifest),
          Effect.mapError(() => new OfflineFileMissing({ file: 'catalog' })),
        ),
      catalogPath: () => Effect.fail(new OfflineFileMissing({ file: 'catalog' })),
      deltaPath: () => Effect.fail(new OfflineFileMissing({ file: 'delta' })),
      openCatalog: (country: OfflineCountry) => openObject(offlineFiles(country).catalog, 'catalog'),
      openDelta: (country: OfflineCountry) => openObject(offlineFiles(country).delta, 'delta'),
    }),
  );
}
