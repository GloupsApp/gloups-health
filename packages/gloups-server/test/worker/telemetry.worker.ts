import { BetterAuth } from '@alchemy.run/better-auth';
import { CloudflareD1 } from '@alchemy.run/better-auth/CloudflareD1';
import * as Cloudflare from '@alchemy.run/cloudflare';
import * as DomainCloudflare from '@alchemy.run/domain/Cloudflare';
import { mobileEventBatchSchema } from '@gloups/contracts';
import { CurrentPerson } from '@gloups/domain/CurrentPerson.context';
import { PersonId } from '@gloups/domain/Person.id';
import { Session, Unauthorized } from '@gloups/domain/Session.middleware';
import { RuntimeContext } from 'alchemy';
import * as Http from 'alchemy/Http';
import { bearer } from 'better-auth/plugins';
import { Console, Context, Effect, Layer, Schema, String as Str } from 'effect';
import { McpProtocol, McpServer, Tool, Toolkit } from 'effect/ai';
import { HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { Settings } from '../../src/Settings.ts';
import { observeRequests } from '../../src/Telemetry/Metrics.ts';
import { MobileEvents } from '../../src/Telemetry/MobileEvents.ts';
import { PrivateTelemetry } from '../../src/Telemetry/PrivateTelemetry.ts';
import { Probe, ProbeApi, ProbeHandlers } from './telemetry.model.ts';

/*
 * A Worker with every kind of thing the API does, so that what each records
 * meets the real exporters: sign-in on D1, the health journal on Durable
 * Objects, live reads, an agent's tool, a photo in R2 and the app's events.
 */

const AccountsDb = Cloudflare.D1.Database('AccountsDb');
const Photos = Cloudflare.R2.Bucket('Photos');

const makeAuth = Effect.gen(function* () {
  const { authSecret } = yield* Settings;
  const runtime = yield* RuntimeContext;
  const auth = yield* BetterAuth({
    baseURL: 'http://localhost',
    basePath: '/api/auth',
    secret: authSecret,
    emailAndPassword: { enabled: true },
    plugins: [bearer({ requireSignature: true })],
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
  });
  return {
    fetch: auth.fetch.pipe(Effect.provideService(RuntimeContext, runtime)),
    whose: (authorization: string) =>
      auth.getSession(new Headers({ authorization })).pipe(
        Effect.map((session) => session?.user.id),
        Effect.orDie,
        Effect.provideService(RuntimeContext, runtime),
      ),
  };
});
class Auth extends Context.Service<Auth, Effect.Success<typeof makeAuth>>()(
  '@gloups/server/test/worker/telemetry.worker/Auth',
) {
  static readonly layer = Layer.effect(Auth, makeAuth).pipe(Layer.provide(RuntimeContext.phantom));
}

const SessionLive = Layer.effect(
  Session,
  Effect.gen(function* () {
    const auth = yield* Auth;
    return (effect, { headers }) =>
      Effect.gen(function* () {
        const id = yield* auth.whose(headers.authorization ?? '');
        if (id === undefined) return yield* Unauthorized.make();
        return yield* Effect.provideService(effect, CurrentPerson, { personId: PersonId.make(id) });
      });
  }),
);

const AddNoteTool = Tool.make('add_note', {
  parameters: Schema.Struct({ person: PersonId, text: Schema.String }),
  success: Schema.Struct({ added: Schema.Boolean }),
});
const Tools = Toolkit.make(AddNoteTool);

const Handlers = Tools.toLayer(
  Effect.gen(function* () {
    const host = yield* Effect.context<Effect.Services<typeof ProbeApi.clientInProcess>>();
    return Tools.of({
      add_note: ({ person, text }) =>
        Effect.gen(function* () {
          const api = yield* ProbeApi.clientInProcess;
          yield* api.AddNote({ person, text, kg: 71.37 });
          return { added: true };
        }).pipe(
          Effect.provideService(Session, (effect) =>
            Effect.provideService(effect, CurrentPerson, { personId: person }),
          ),
          Effect.orDie,
          Effect.scoped,
          Effect.provideContext(host),
        ),
    });
  }),
);
const Mcp = McpServer.layerHttp({
  name: 'Probe',
  version: '1.0.0',
  path: '/mcp',
  protocols: [McpProtocol.v2025_11_25],
  allowSubscriptions: false,
  registrations: McpServer.toolkit(Tools).pipe(Layer.provide(Handlers)),
});

/** The local runtime drops what is written to Analytics Engine, so the rows are kept here too. */
const written: unknown[] = [];
const RowsKept = Layer.effect(
  Cloudflare.AnalyticsEngine.WriteDataset,
  Effect.gen(function* () {
    const real = yield* Cloudflare.AnalyticsEngine.WriteDataset;
    return (dataset: Cloudflare.AnalyticsEngine.Dataset) =>
      Effect.map(real(dataset), (client) => ({
        ...client,
        writeDataPoint: (point: Cloudflare.AnalyticsEngine.DataPoint) =>
          Effect.sync(() => written.push(point)).pipe(Effect.andThen(client.writeDataPoint(point))),
      }));
  }),
).pipe(Layer.provide(Cloudflare.AnalyticsEngine.WriteDatasetBinding));

const Hosted = SessionLive.pipe(
  Layer.provideMerge(Auth.layer),
  Layer.provideMerge(Probe.layer(ProbeHandlers)),
  Layer.provideMerge(MobileEvents.layer),
  Layer.provideMerge(Cloudflare.R2.ReadWriteBucketBinding),
  Layer.provide([DomainCloudflare.layerDurableObjects({ jurisdiction: 'eu' }), CloudflareD1(AccountsDb), RowsKept]),
  Layer.provideMerge(PrivateTelemetry),
  Layer.provide(Settings.layer),
);

export default class TelemetryProbe extends Cloudflare.Worker<TelemetryProbe>()(
  'TelemetryProbe',
  {
    main: import.meta.url,
    compatibility: { flags: ['nodejs_compat'], date: '2026-08-31' },
    observability: { enabled: false },
  },
  Effect.gen(function* () {
    // Before any event: the exporters are not there yet. The deploy runs this too, and may say it.
    if (globalThis.__ALCHEMY_RUNTIME__ === true)
      yield* Effect.logWarning('synthetic-secret at the start of an isolate');
    const auth = yield* Auth;
    const journal = yield* ProbeApi;
    const mobile = yield* MobileEvents;
    const photos = yield* Cloudflare.R2.ReadWriteBucket(Photos);

    const Edge = HttpRouter.addAll([
      HttpRouter.route(
        'PUT',
        '/media/photos/:mealId/:position',
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest;
          const { mealId } = yield* HttpRouter.params;
          const bytes = yield* request.arrayBuffer;
          yield* photos.put(`${mealId}/0.jpg`, bytes);
          return HttpServerResponse.empty();
        }),
      ),
      HttpRouter.route(
        'POST',
        '/api/telemetry/mobile',
        Effect.gen(function* () {
          const { events } = yield* HttpServerRequest.schemaBodyJson(mobileEventBatchSchema);
          yield* mobile.record(events);
          return HttpServerResponse.empty({ status: 202 });
        }),
      ),
      HttpRouter.route(
        'GET',
        '/rows',
        Effect.sync(() => HttpServerResponse.jsonUnsafe(written)),
      ),
      // Shows the test that it does hear the console.
      HttpRouter.route(
        'GET',
        '/console',
        Console.log('heard from the console').pipe(Effect.as(HttpServerResponse.empty())),
      ),
    ]);
    const edge = yield* Edge.pipe(
      Layer.merge(Mcp),
      Layer.provide(Http.Platform),
      HttpRouter.toHttpEffect,
      Effect.orDie,
    );

    return {
      fetch: observeRequests(
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest;
          const { pathname } = new URL(request.url, 'http://localhost');
          if (Str.startsWith(pathname, '/api/auth/')) return yield* auth.fetch;
          if (Str.startsWith(pathname, '/api/journal')) return yield* journal.fetch;
          return yield* edge.pipe(Effect.orDie);
        }),
      ),
    };
  }).pipe(Effect.provide(Hosted)),
) {}
