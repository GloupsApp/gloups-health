import * as Cloudflare from '@alchemy.run/cloudflare';
import { EdgeApi, RateLimit, SignedIn, SignedInPerson, SignedOut } from '@gloups/contracts';
import { EstimateCache } from '@gloups/domain/Ai/EstimateCache';
import { Estimated } from '@gloups/domain/Ai/Estimation';
import { type Spend, SpendLedger, SpendPurpose } from '@gloups/domain/Ai/SpendLedger';
import { Catalogue, OfflineCountry } from '@gloups/domain/Catalogue.external';
import { PersonId } from '@gloups/domain/Person.id';
import { StoredProduct } from '@gloups/domain/rules/product';
import * as Http from 'alchemy/Http';
import { Array as Arr, Effect, Layer, Option, Schema, String as Str } from 'effect';
import { HttpClient, HttpClientResponse, HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { HttpApi, HttpApiBuilder } from 'effect/http-api';
import { AccountsDb } from '../../src/Identity/AccountsDb.ts';
import { CatalogBucket } from '../../src/Library/CatalogBucket.ts';
import { CatalogueLive } from '../../src/Library/Catalogue.ts';
import { CatalogueEdge } from '../../src/Library/CatalogueEdge.ts';
import { EstimateCacheLive } from '../../src/Library/EstimateCache.ts';
import { LibraryDb } from '../../src/Library/LibraryDb.ts';
import { OfflineCatalogueLive } from '../../src/Library/OfflineCatalogue.ts';
import { ProductImagesLive } from '../../src/Library/ProductImages.ts';
import { SpendLedgerLive } from '../../src/Spend/SpendLedger.ts';

/** `EdgeApi` with nothing but its catalogue: the same group, under the same name. */
const CatalogueApi = HttpApi.make(EdgeApi.identifier).add(EdgeApi.groups.catalogue);

/** Whoever sends a token. The real check is tested with the sessions it reads. */
const SignedInAsTold = Layer.succeed(SignedIn, (effect) =>
  Effect.gen(function* () {
    const { headers } = yield* HttpServerRequest.HttpServerRequest;
    if (headers.authorization === undefined) return yield* SignedOut.make({});
    return yield* Effect.provideService(effect, SignedInPerson, { personId: 'sam' });
  }),
);
const Unlimited = Layer.succeed(RateLimit, (effect) => effect);

const asked: string[] = [];

const answers: Record<string, () => Response> = {
  '/api/v2/product/3033710065967.json': () =>
    Response.json({
      status: 1,
      product: {
        product_name: 'Skyr Nature',
        product_name_fr: 'Skyr nature',
        nutriments: { 'energy-kcal_100g': 64 },
        additives_tags: ['en:e250'],
      },
    }),
  '/api/v2/product/9999999999994.json': () => new Response('', { status: 503 }),
  '/api/v2/taxonomy': () => Response.json({ 'en:e250': { name: { en: 'E250 - Sodium nitrite' } } }),
  '/api/v2/search': () =>
    Response.json({ products: [{ code: '1111111111111', product_name: 'Skyr vanille', nutriscore_grade: 'a' }] }),
  '/images/products/303/front_fr.12.200.jpg': () => new Response(new Uint8Array([1, 2, 3])),
  '/images/products/303/front_fr.12.full.jpg': () => new Response(new Uint8Array([4, 5, 6, 7])),
};

/** The outside source, answered here: nothing leaves the test. */
const OpenFoodFacts = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make((request, url) =>
    Effect.sync(() => {
      asked.push(url.href);
      const down = Str.includes(url.search, 'e999');
      const answer = down ? undefined : answers[url.pathname];
      return HttpClientResponse.fromWeb(request, answer?.() ?? new Response('', { status: 404 }));
    }),
  ),
);

const Spent: Schema.Codec<Spend, unknown> = Schema.Struct({
  person: Schema.NullOr(PersonId),
  purpose: SpendPurpose,
  model: Schema.String,
  inputTokens: Schema.Finite,
  outputTokens: Schema.Finite,
  cachedTokens: Schema.Finite,
  cacheWriteTokens: Schema.Finite,
  costUsd: Schema.Finite,
  durationMs: Schema.Finite,
});

const Text = Schema.String;
/** What the journal and the model's side ask for, and doors to the storage beneath. */
const Call = Schema.Union([
  Schema.TaggedStruct('Product', { barcode: Text }),
  Schema.TaggedStruct('FetchProduct', { barcode: Text }),
  Schema.TaggedStruct('SaveProduct', { product: StoredProduct }),
  Schema.TaggedStruct('Entry', { barcode: Text }),
  Schema.TaggedStruct('Search', { text: Text }),
  Schema.TaggedStruct('Alternatives', { categories: Schema.Array(Text), grade: Text }),
  Schema.TaggedStruct('Additives', { codes: Schema.Array(Text) }),
  Schema.TaggedStruct('Manifest', { country: OfflineCountry }),
  Schema.TaggedStruct('ReadEstimate', { key: Text }),
  Schema.TaggedStruct('WriteEstimate', { key: Text, value: Estimated }),
  Schema.TaggedStruct('Spend', { spend: Spent }),
  Schema.TaggedStruct('Sql', { of: Schema.Literals(['library', 'accounts']), statements: Schema.Array(Text) }),
  Schema.TaggedStruct('Put', { key: Text, base64: Schema.Uint8ArrayFromBase64 }),
  Schema.TaggedStruct('Asked', {}),
]);

/** The library as the API's Worker serves it, with a door to the ports behind it. */
export default class LibraryProbe extends Cloudflare.Worker<LibraryProbe>()(
  'LibraryProbe',
  { main: import.meta.url, compatibility: { flags: ['nodejs_compat'], date: '2026-08-31' } },
  Effect.gen(function* () {
    const catalogue = yield* Catalogue;
    const estimates = yield* EstimateCache;
    const ledger = yield* SpendLedger;
    const bucket = yield* Cloudflare.R2.ReadWriteBucket(CatalogBucket);
    const library = yield* Cloudflare.D1.QueryDatabase(LibraryDb);
    const accounts = yield* Cloudflare.D1.QueryDatabase(AccountsDb);
    const edge = yield* HttpApiBuilder.layer(CatalogueApi).pipe(
      Layer.provide(CatalogueEdge),
      Layer.provide([SignedInAsTold, Unlimited, Http.Platform]),
      HttpRouter.toHttpEffect,
      Effect.orDie,
    );

    const answer = Effect.fnUntraced(function* () {
      const call = yield* HttpServerRequest.schemaBodyJson(Call);
      switch (call._tag) {
        case 'Product':
          return yield* catalogue.product(call);
        case 'FetchProduct':
          return yield* catalogue.fetchProduct(call);
        case 'SaveProduct':
          return yield* Effect.as(catalogue.saveProduct(call.product), null);
        case 'Entry':
          return yield* catalogue.entry(call);
        case 'Search':
          return yield* catalogue.search(call);
        case 'Alternatives':
          return yield* catalogue.alternatives(call);
        case 'Additives':
          return yield* catalogue.additives(call);
        case 'Manifest':
          return yield* catalogue.manifest(call);
        case 'ReadEstimate':
          return yield* Effect.map(estimates.read(call.key), Option.getOrNull);
        case 'WriteEstimate':
          return yield* Effect.as(estimates.write(call.key, call.value), null);
        case 'Spend':
          return yield* Effect.as(ledger.record(call.spend), null);
        case 'Sql': {
          const db = call.of === 'library' ? library : accounts;
          const results = yield* db.batch(Arr.map(call.statements, (sql) => db.prepare(sql)));
          return Arr.lastNonEmpty(results as Arr.NonEmptyArray<(typeof results)[number]>).results;
        }
        case 'Put':
          return yield* Effect.as(bucket.put(call.key, call.base64), null);
        case 'Asked':
          return Arr.copy(asked);
      }
    });

    return {
      fetch: Effect.gen(function* () {
        const { url } = yield* HttpServerRequest.HttpServerRequest;
        if (!Str.startsWith(url, '/ports')) return yield* edge;
        return yield* answer().pipe(
          Effect.catchTag('CatalogueUnavailable', ({ _tag }) => Effect.succeed({ failure: _tag })),
          Effect.orDie,
          Effect.map((found) => HttpServerResponse.jsonUnsafe(found)),
        );
      }),
    };
  }).pipe(
    Effect.provide(
      Layer.mergeAll(CatalogueLive, ProductImagesLive, EstimateCacheLive, SpendLedgerLive).pipe(
        Layer.provideMerge(OfflineCatalogueLive),
        Layer.provideMerge(Layer.mergeAll(Cloudflare.D1.QueryDatabaseBinding, Cloudflare.R2.ReadWriteBucketBinding)),
        Layer.provide(OpenFoodFacts),
      ),
    ),
  ),
) {}
