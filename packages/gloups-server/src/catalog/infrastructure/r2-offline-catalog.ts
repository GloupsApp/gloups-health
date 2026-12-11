import type * as Cloudflare from '@alchemy.run/cloudflare';
import { Effect, Layer } from 'effect';
import { withWorkerRuntime } from '../../infra/worker-runtime';
import { OfflineCatalog } from '../application/offline-catalog';
import { OfflineFileMissing } from '../domain/errors';
import type { OfflineCountry } from '../domain/offline-country';
import { decodeOfflineManifest, offlineFiles } from './offline-files';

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
      withWorkerRuntime,
      Effect.mapError(() => OfflineFileMissing.make({ file })),
      Effect.flatMap((object) =>
        object === null
          ? Effect.fail(OfflineFileMissing.make({ file }))
          : Effect.succeed({ _tag: 'Stream' as const, stream: object.body, contentLength: object.size }),
      ),
    );

  return Layer.succeed(
    OfflineCatalog,
    OfflineCatalog.of({
      manifest: (country: OfflineCountry) =>
        bucket.get(keyFor(offlineFiles(country).manifest)).pipe(
          withWorkerRuntime,
          Effect.mapError(() => OfflineFileMissing.make({ file: 'catalog' })),
          Effect.flatMap((object) =>
            object === null
              ? Effect.fail(OfflineFileMissing.make({ file: 'catalog' }))
              : object.text().pipe(Effect.mapError(() => OfflineFileMissing.make({ file: 'catalog' }))),
          ),
          Effect.flatMap(decodeOfflineManifest),
          Effect.mapError(() => OfflineFileMissing.make({ file: 'catalog' })),
        ),
      openCatalog: (country: OfflineCountry) => openObject(offlineFiles(country).catalog, 'catalog'),
      openDelta: (country: OfflineCountry) => openObject(offlineFiles(country).delta, 'delta'),
    }),
  );
}
