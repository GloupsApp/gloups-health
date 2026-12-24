import * as Cloudflare from '@alchemy.run/cloudflare';
import * as DomainCloudflare from '@alchemy.run/domain/Cloudflare';
import { AccountDirectory } from '@gloups/domain/AccountDirectory.external';
import { Gloups, GloupsHandlers } from '@gloups/domain/Gloups.model';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import { SilentModel } from '@gloups/domain/testing/silence';
import { Effect, Layer, Schema } from 'effect';
import { HttpClient, HttpClientResponse, HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { bindingContext } from '../../src/binding-context.ts';
import { Subscriptions } from '../../src/Billing/Subscriptions.ts';
import { EdgeLive } from '../../src/Edge/EdgeLive.ts';
import { HealthzUntraced } from '../../src/Edge/Healthz.ts';
import { RateLimitsLive, ThrottleLive } from '../../src/Edge/RateLimits.ts';
import { StrictCounterLive } from '../../src/Edge/StrictCounter.ts';
import { AccountDirectoryLive } from '../../src/Identity/AccountDirectory.ts';
import { AgentGrantsLive } from '../../src/Identity/AgentGrants.ts';
import { AuthLive } from '../../src/Identity/Auth.ts';
import { SessionLive } from '../../src/Identity/Session.ts';
import { OfflineCatalogueLive } from '../../src/Library/OfflineCatalogue.ts';
import { ProductImagesLive } from '../../src/Library/ProductImages.ts';
import { PhotosLive } from '../../src/Photos/Photos.ts';
import { PhotoStoreLive } from '../../src/Photos/PhotoStore.ts';
import { SettingsLive } from '../../src/Settings.ts';
import { observeRequests } from '../../src/Telemetry/Metrics.ts';
import { MobileEventsLive } from '../../src/Telemetry/MobileEvents.ts';
import { PrivateTelemetry } from '../../src/Telemetry/PrivateTelemetry.ts';

let accountsDown = false;

/** The accounts' database, which the test can take down: it then really refuses what it is asked. */
const Accounts = Layer.effect(
  Cloudflare.D1.QueryDatabase,
  Effect.gen(function* () {
    const real = yield* Cloudflare.D1.QueryDatabase;
    return (database: Cloudflare.D1.Database) =>
      real(database).pipe(
        Effect.map((client) => ({
          ...client,
          prepare: (sql: string) => client.prepare(accountsDown ? 'SELECT synthetic FROM nowhere' : sql),
        })),
      );
  }),
).pipe(Layer.provide(Cloudflare.D1.QueryDatabaseBinding));

/** Nobody has a picture of anything, and nothing leaves the test. */
const NoOutside = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make((request) =>
    Effect.succeed(HttpClientResponse.fromWeb(request, new Response('', { status: 404 }))),
  ),
);

/** The store, asked of someone whose subscription came from an account that is gone: it knows them by this name. */
const Store = Layer.effect(
  Subscriptions,
  Effect.gen(function* () {
    const directory = yield* AccountDirectory;
    const host = yield* bindingContext;
    return Subscriptions.of({
      paidUntil: (person) =>
        directory.email({ person }).pipe(
          Effect.map((email) => (email === 'store-back@example.test' ? 4_000_000_000_000 : null)),
          Effect.provideContext(host),
        ),
    });
  }),
).pipe(Layer.provide(AccountDirectoryLive));

const Hosted = Layer.mergeAll(AgentGrantsLive, SessionLive).pipe(
  Layer.provideMerge(AuthLive),
  Layer.provideMerge(ThrottleLive),
  Layer.provideMerge(Gloups.layer(GloupsHandlers).pipe(Layer.provide([PhotoStoreLive, SilentModel]))),
  Layer.provideMerge(
    Layer.mergeAll(
      AccountDirectoryLive,
      HealthzUntraced,
      MobileEventsLive,
      OfflineCatalogueLive,
      PhotosLive,
      ProductImagesLive.pipe(Layer.provide(NoOutside)),
      RateLimitsLive.pipe(Layer.provide(StrictCounterLive)),
      Store,
    ),
  ),
  Layer.provideMerge(Accounts),
  Layer.provide([
    Cloudflare.AnalyticsEngine.WriteDatasetBinding,
    Cloudflare.Images.ImagesBinding,
    Cloudflare.R2.ReadWriteBucketBinding,
    Cloudflare.Workers.RateLimitBinding,
    DomainCloudflare.layerDurableObjects({ jurisdiction: 'eu' }),
  ]),
  Layer.provideMerge(PrivateTelemetry),
  Layer.provideMerge(SettingsLive),
);

/** The edge as the API hosts it, in front of the real journal. */
export default class EdgeProbe extends Cloudflare.Worker<EdgeProbe>()(
  'EdgeProbe',
  {
    main: import.meta.url,
    compatibility: { flags: ['nodejs_compat'], date: '2026-08-31' },
    observability: { enabled: false },
  },
  Effect.gen(function* () {
    const journal = yield* GloupsApi;
    const answer = yield* Layer.mergeAll(
      EdgeLive,
      HttpRouter.add('*', '/api/*', journal.fetch),
      HttpRouter.add(
        'POST',
        '/probe/accounts',
        Effect.gen(function* () {
          const { down } = yield* HttpServerRequest.schemaBodyJson(Schema.Struct({ down: Schema.Boolean }));
          accountsDown = down;
          return HttpServerResponse.empty();
        }),
      ),
    ).pipe(HttpRouter.toHttpEffect, Effect.orDie);
    return { fetch: observeRequests(answer).pipe(Effect.orDie) };
  }).pipe(Effect.provide(Hosted)),
) {}
