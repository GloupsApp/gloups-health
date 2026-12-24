import * as Cloudflare from '@alchemy.run/cloudflare';
import * as DomainCloudflare from '@alchemy.run/domain/Cloudflare';
import { aiLive } from '@gloups/ai';
import { AiScripted } from '@gloups/ai/scripted';
import { Gloups, GloupsHandlers } from '@gloups/domain/Gloups.model';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import * as Alchemy from 'alchemy';
import { RemovalPolicy } from 'alchemy/RemovalPolicy';
import { ByteSize, Effect, Layer, String as Str } from 'effect';
import { FetchHttpClient, HttpRouter, HttpServerRequest } from 'effect/http';
import { McpLive } from './Agents/Mcp.ts';
import { SubscriptionsLive } from './Billing/Subscriptions.ts';
import { CutoverEdge } from './Cutover/CutoverEdge.ts';
import { EdgeLive } from './Edge/EdgeLive.ts';
import { unavailable } from './Edge/Fallback.ts';
import { Healthz, HealthzUntraced } from './Edge/Healthz.ts';
import { RateLimitsLive, ThrottleLive } from './Edge/RateLimits.ts';
import { StrictCounterLive } from './Edge/StrictCounter.ts';
import { AccountDirectoryLive } from './Identity/AccountDirectory.ts';
import { AgentGrantsLive } from './Identity/AgentGrants.ts';
import { AuthLive } from './Identity/Auth.ts';
import { SessionLive } from './Identity/Session.ts';
import { CatalogueLive } from './Library/Catalogue.ts';
import { EstimateCacheLive } from './Library/EstimateCache.ts';
import { OfflineCatalogueLive } from './Library/OfflineCatalogue.ts';
import { ProductImagesLive } from './Library/ProductImages.ts';
import { NamedPhotos } from './Photos/NamedPhotos.ts';
import { PhotosLive } from './Photos/Photos.ts';
import { PhotoStoreLive } from './Photos/PhotoStore.ts';
import { cutover, PROD_API_URL, Settings, SettingsLive } from './Settings.ts';
import { SpendLedgerLive } from './Spend/SpendLedger.ts';
import { observeRequests } from './Telemetry/Metrics.ts';
import { MobileEventsLive } from './Telemetry/MobileEvents.ts';
import { PrivateTelemetry } from './Telemetry/PrivateTelemetry.ts';

/** Frankfurt, near the databases. Where the code runs is a matter of speed: storage has its own rule. */
export const EU_PLACEMENT = { mode: 'targeted', region: 'aws:eu-central-1' } as const;

/**
 * The routes that bring one of production's addresses to a new Worker once the
 * data moves. A route goes before the custom domain the old Worker holds, so
 * without it the old one answers again.
 */
export const routesTo = (address: string) =>
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack;
    const moved = stage === 'prod' && (yield* cutover(stage)) !== 'off';
    return moved ? [{ pattern: `${new URL(address).hostname}/*` }] : [];
  }).pipe(Effect.orDie);

/**
 * How the code is put together, to start within the second Cloudflare gives.
 * `start.test.ts` holds its size, and loads every file it makes.
 */
const FAST_START = {
  preserveEntrySignatures: 'strict',
  output: {
    // By default each module is wrapped in a function that runs it on demand, which V8 reads twice.
    strictExecutionOrder: false,
    // Effect notes where each function is defined, by the hundred as the code loads. For the
    // first of them in a file, workerd reads that whole file again to work out the line.
    banner: 'globalThis.Object.defineProperty(globalThis.Error,"stackTraceLimit",{get(){},set(){},configurable:true});',
    footer:
      'globalThis.Object.defineProperty(globalThis.Error,"stackTraceLimit",{value:10,writable:true,enumerable:true,configurable:true});',
  },
} as const;

/** Workers AI, asked for by whoever needs it: a Worker that asks for it is bound to the real account. */
const workersAi = Effect.suspend(() => Cloudflare.Workers.AI().asEffect());

/** Production and its rehearsal ask the real model. A preview and a local run cost nothing, and need no key. */
const Ai = Effect.map(Alchemy.Stage, (stage) => (stage === 'prod' || stage === 'staging' ? aiLive(workersAi) : AiScripted)).pipe(
  Layer.unwrap,
);

/** What the journal reaches outside itself. */
const Ports = Layer.mergeAll(Ai, CatalogueLive, PhotoStoreLive).pipe(
  Layer.provide([EstimateCacheLive, SpendLedgerLive]),
);

const Hosted = Layer.mergeAll(AgentGrantsLive, SessionLive).pipe(
  Layer.provideMerge(AuthLive),
  Layer.provideMerge(ThrottleLive),
  Layer.provideMerge(Gloups.layer(GloupsHandlers).pipe(Layer.provide(Ports))),
  Layer.provideMerge(
    Layer.mergeAll(
      AccountDirectoryLive,
      HealthzUntraced,
      MobileEventsLive,
      OfflineCatalogueLive,
      PhotosLive,
      ProductImagesLive,
      RateLimitsLive.pipe(Layer.provide(StrictCounterLive)),
      SubscriptionsLive,
    ),
  ),
  Layer.provide(FetchHttpClient.layer),
  Layer.provideMerge(Cloudflare.D1.QueryDatabaseBinding),
  Layer.provide([
    Cloudflare.AnalyticsEngine.WriteDatasetBinding,
    Cloudflare.Images.ImagesBinding,
    Cloudflare.R2.ReadWriteBucketBinding,
    Cloudflare.Workers.AIBinding,
    Cloudflare.Workers.RateLimitBinding,
    // Where the journal is kept. Another jurisdiction would start it empty.
    DomainCloudflare.layerDurableObjects({ jurisdiction: 'eu' }),
  ]),
  // What production protects with this Worker is people's data, not the telemetry's.
  Layer.provideMerge(PrivateTelemetry.pipe(Layer.provide(Layer.succeed(RemovalPolicy, 'destroy')))),
  Layer.provideMerge(SettingsLive),
);

/** The largest command is a meal of a hundred foods, under half of this. */
const JOURNAL_LIMIT = ByteSize.mebibytes(1);

const Journal = Effect.map(GloupsApi, ({ fetch }) =>
  HttpRouter.add(
    '*',
    '/api/*',
    Effect.provideService(fetch, HttpServerRequest.MaxBodySize, JOURNAL_LIMIT),
  ),
).pipe(Layer.unwrap);

/** All the API answers. */
const Open = Layer.mergeAll(EdgeLive, Journal, McpLive, NamedPhotos);

/** While production's data moves, nobody writes. Phones keep what waits on a 503. */
const Closed = Layer.merge(unavailable({ message: 'moving', retryAfterSeconds: 300 }), Healthz);

/** Nobody then, but the owner's import. */
const Importing = Layer.merge(Closed, CutoverEdge);

type Served = typeof Open | typeof Importing;
type Doors = Layer.Layer<never, Layer.Error<Served>, Layer.Services<Served>>;

/**
 * Gloups' API: the health journal on Durable Objects, and beside it accounts,
 * photos, the catalogue and the agents' door. Its logical id, the model's name
 * and the jurisdiction above are fixed for good: with another, the journal
 * would start empty.
 */
export default class GloupsWorker extends Cloudflare.Worker<GloupsWorker>()(
  'Gloups',
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack;
    return {
      main: import.meta.url,
      build: FAST_START,
      // The older registry compiles at the start even the files that only a later `import()` loads.
      compatibility: { flags: ['nodejs_compat', 'new_module_registry'], date: '2026-08-31' },
      // Cloudflare's own logs keep full addresses, and apply no allowlist.
      observability: { enabled: false },
      placement: EU_PLACEMENT,
      routes: yield* routesTo(PROD_API_URL),
      // Where a local run is told that it answers.
      ...(Str.startsWith(stage, 'dev') ? { dev: { port: 3000, strictPort: true } } : {}),
    };
  }),
  Effect.gen(function* () {
    const { cutover: moving } = yield* Settings;
    const doors: Doors = moving === 'open' ? Open : moving === 'importing' ? Importing : Closed;
    const answer = yield* doors.pipe(HttpRouter.toHttpEffect, Effect.orDie);
    return { fetch: observeRequests(answer).pipe(Effect.orDie) };
  }).pipe(Effect.provide(Hosted)),
) {}
