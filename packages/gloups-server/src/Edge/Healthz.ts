import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Alchemy from 'alchemy';
import { Context, Effect, Layer } from 'effect';
import { HttpMiddleware, HttpRouter, HttpServerResponse } from 'effect/http';
import { AccountsDb } from '../Identity/AccountsDb.ts';
import { recordDatabaseReady } from '../Telemetry/Metrics.ts';

const HEALTHZ = '/healthz';

/** Probes call it every few seconds, so it has no limit, and says nothing but whether the API can work. */
export const Healthz = Effect.gen(function* () {
  const accounts = yield* Cloudflare.D1.QueryDatabase(AccountsDb);
  const host = yield* Effect.context<Alchemy.RuntimeContext>().pipe(Effect.map(Context.pick(Alchemy.RuntimeContext)));
  return HttpRouter.add(
    'GET',
    HEALTHZ,
    Effect.gen(function* () {
      const ready = yield* accounts.prepare('SELECT 1').first().pipe(
        Effect.as(true),
        Effect.catchCause(() => Effect.succeed(false)),
        Effect.provideContext(host),
      );
      yield* recordDatabaseReady(ready);
      return HttpServerResponse.jsonUnsafe({ status: ready ? 'ok' : 'unavailable' }, { status: ready ? 200 : 503 });
    }),
  );
}).pipe(Layer.unwrap, Layer.provide(Alchemy.RuntimeContext.phantom));

/**
 * A probe's request is no news. The span of a request starts before any route,
 * in what the Worker builds for each event, so this joins the exporters there.
 */
export const HealthzUntraced = Alchemy.Telemetry.layer(HttpMiddleware.layerTracerDisabledForUrls([HEALTHZ]));
