import { describe, expect, it } from 'bun:test';
import type * as Cloudflare from '@alchemy.run/cloudflare';
import { Effect, Schema, Stream } from 'effect';
import { OfflineCatalog } from '../application/offline-catalog';
import { r2OfflineCatalogLayer } from './r2-offline-catalog';

describe('r2 offline catalog', () => {
  it('reads manifests and opens catalog and delta streams from R2', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const manifestJson = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))({
          version: '2026-12-09',
          products: 1000,
          bytes: 4096,
          country: 'fr',
          delta: { from: '2026-12-08', bytes: 128 },
        });
        const objects = new Map<string, Uint8Array>([
          ['offline/catalog-fr.json', new TextEncoder().encode(manifestJson)],
          ['offline/catalog-fr.sqlite.gz', new Uint8Array([1, 2, 3])],
          ['offline/catalog-fr.delta.json.gz', new Uint8Array([4, 5])],
        ]);

        const bucket = {
          get: (key: string) =>
            Effect.sync(() => {
              const bytes = objects.get(key);
              if (bytes === undefined) return null;
              return {
                key,
                size: bytes.byteLength,
                body: Stream.make(bytes),
                text: () => Effect.succeed(new TextDecoder().decode(bytes)),
              } as unknown as Cloudflare.R2.ObjectBody;
            }),
        } as unknown as Cloudflare.R2.ReadWriteBucketClient;

        yield* Effect.gen(function* () {
          const offline = yield* OfflineCatalog;
          const manifest = yield* offline.manifest('fr');
          expect(manifest.version).toBe('2026-12-09');
          expect(manifest.products).toBe(1000);

          const catalog = yield* offline.openCatalog('fr');
          expect(catalog._tag).toBe('Stream');

          const delta = yield* offline.openDelta('fr');
          expect(delta._tag).toBe('Stream');

          const missing = yield* Effect.flip(offline.manifest('us'));
          expect(missing._tag).toBe('OfflineFileMissing');
        }).pipe(Effect.provide(r2OfflineCatalogLayer(bucket)));
      }),
    ));
});
