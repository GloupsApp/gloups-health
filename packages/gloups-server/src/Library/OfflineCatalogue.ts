import * as Cloudflare from '@alchemy.run/cloudflare';
import { type OfflineCountry, OfflineManifest } from '@gloups/domain/Catalogue.external';
import { RuntimeContext } from 'alchemy';
import { Context, Effect, Layer, Schema, Struct } from 'effect';
import { CatalogBucket } from './CatalogBucket.ts';

/** What a country's build is called, both where it is made and where phones find it. */
export const offlineFiles = (country: OfflineCountry) => ({
  catalogue: `catalog-${country}.sqlite.gz`,
  changes: `catalog-${country}.delta.json.gz`,
  /** Sent last: without it, the build is not there. */
  manifest: `catalog-${country}.json`,
});

const inBucket = (file: string) => `offline/${file}`;

/** The first builds did not say what had changed. */
export const ManifestFile = OfflineManifest.mapFields(
  Struct.evolve({ delta: (delta) => delta.pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))) }),
).pipe(Schema.fromJsonString);

const decode = Schema.decodeEffect(ManifestFile);

export type CatalogBucketClient = Pick<Cloudflare.R2.ReadWriteBucketClient, 'get' | 'put'>;

/** The catalogues built for phones to hold, one for each country, gzipped as they were sent. */
export class OfflineCatalogue extends Context.Service<
  OfflineCatalogue,
  {
    /** Null when none was built for that country. */
    manifest(country: OfflineCountry): Effect.Effect<OfflineManifest | null>;
    /** The whole catalogue, a SQLite file. */
    openCatalogue(country: OfflineCountry): Effect.Effect<Cloudflare.R2.ObjectBody | null>;
    /** What changed since the build before, as JSON. */
    openChanges(country: OfflineCountry): Effect.Effect<Cloudflare.R2.ObjectBody | null>;
  }
>()('@gloups/server/Library/OfflineCatalogue') {
  static readonly layer = Layer.effect(
    OfflineCatalogue,
    Effect.gen(function* () {
      const bucket = yield* Cloudflare.R2.ReadWriteBucket(CatalogBucket);
      return yield* offlineCatalogueIn(bucket);
    }),
  );
}

export const offlineCatalogueIn = Effect.fnUntraced(function* (bucket: Pick<CatalogBucketClient, 'get'>) {
  // Bindings ask for the runtime in their types alone.
  const runtime = yield* Layer.build(RuntimeContext.phantom);

  const manifest = Effect.fn('OfflineCatalogue.manifest')(function* (country: OfflineCountry) {
    const object = yield* bucket.get(inBucket(offlineFiles(country).manifest));
    if (object === null) return null;
    const text = yield* object.text();
    return yield* decode(text);
  }, Effect.provideContext(runtime), Effect.orDie);

  const open = (file: string) => bucket.get(inBucket(file)).pipe(Effect.provideContext(runtime), Effect.orDie);

  return OfflineCatalogue.of({
    manifest,
    openCatalogue: Effect.fnUntraced(function* (country) {
      const built = yield* manifest(country);
      return built === null ? null : yield* open(offlineFiles(country).catalogue);
    }),
    openChanges: Effect.fnUntraced(function* (country) {
      const built = yield* manifest(country);
      return built === null || built.delta === null ? null : yield* open(offlineFiles(country).changes);
    }),
  });
});
