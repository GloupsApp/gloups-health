import * as Cloudflare from '@alchemy.run/cloudflare';
import * as DomainCloudflare from '@alchemy.run/domain/Cloudflare';
import { Gloups, GloupsHandlers } from '@gloups/domain/Gloups.model';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import { SilentModel } from '@gloups/domain/testing/silence';
import { Effect, Layer, Schema } from 'effect';
import { HttpClient, HttpClientResponse, HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { EdgeLive } from '../../src/Edge/EdgeLive.ts';
import { HealthzUntraced } from '../../src/Edge/Healthz.ts';
import { RateLimits, ThrottleLive } from '../../src/Edge/RateLimits.ts';
import { AccountDirectoryLive } from '../../src/Identity/AccountDirectory.ts';
import { AgentGrants } from '../../src/Identity/AgentGrants.ts';
import { Auth } from '../../src/Identity/Auth.ts';
import { SessionLive } from '../../src/Identity/Session.ts';
import { OfflineCatalogue } from '../../src/Library/OfflineCatalogue.ts';
import { ProductImages } from '../../src/Library/ProductImages.ts';
import { Photos } from '../../src/Photos/Photos.ts';
import { PhotoStoreLive } from '../../src/Photos/PhotoStore.ts';
import { Settings } from '../../src/Settings.ts';
import { observeRequests } from '../../src/Telemetry/Metrics.ts';
import { MobileEvents } from '../../src/Telemetry/MobileEvents.ts';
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

const Hosted = Layer.mergeAll(AgentGrants.layer, SessionLive).pipe(
  Layer.provideMerge(Auth.layer),
  Layer.provideMerge(ThrottleLive),
  Layer.provideMerge(Gloups.layer(GloupsHandlers).pipe(Layer.provide([PhotoStoreLive, SilentModel]))),
  Layer.provideMerge(
    Layer.mergeAll(
      AccountDirectoryLive,
      HealthzUntraced,
      MobileEvents.layer,
      OfflineCatalogue.layer,
      Photos.layer,
      ProductImages.layer.pipe(Layer.provide(NoOutside)),
      RateLimits.layer,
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
  Layer.provideMerge(Settings.layer),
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
