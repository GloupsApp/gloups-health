import * as Cloudflare from '@alchemy.run/cloudflare';
import * as DomainCloudflare from '@alchemy.run/domain/Cloudflare';
import { Gloups, GloupsHandlers } from '@gloups/domain/Gloups.model';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import { SilentModel } from '@gloups/domain/testing/silence';
import { Effect, Layer } from 'effect';
import { FetchHttpClient, HttpRouter } from 'effect/http';
import { McpLive } from '../../src/Agents/Mcp.ts';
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
      // No test here asks for a picture.
      ProductImages.layer.pipe(Layer.provide(FetchHttpClient.layer)),
      RateLimits.layer,
    ),
  ),
  Layer.provideMerge(Cloudflare.D1.QueryDatabaseBinding),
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

/** The three doors on one router, as the API hosts them: the edge, the journal and the agents' own. */
export default class AgentsProbe extends Cloudflare.Worker<AgentsProbe>()(
  'AgentsProbe',
  {
    main: import.meta.url,
    compatibility: { flags: ['nodejs_compat'], date: '2026-08-31' },
    observability: { enabled: false },
  },
  Effect.gen(function* () {
    const journal = yield* GloupsApi;
    const answer = yield* Layer.mergeAll(EdgeLive, McpLive, HttpRouter.add('*', '/api/*', journal.fetch)).pipe(
      HttpRouter.toHttpEffect,
      Effect.orDie,
    );
    return { fetch: observeRequests(answer).pipe(Effect.orDie) };
  }).pipe(Effect.provide(Hosted)),
) {}
