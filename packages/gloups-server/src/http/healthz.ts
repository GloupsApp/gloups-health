import { sql } from 'drizzle-orm';
import { Effect, Layer } from 'effect';
import { HttpRouter, HttpServerResponse } from 'effect/http';
import { Database } from '../db/database';
import { recordDatabaseReady } from '../observability/operations';

/**
 * Outside the public API: probes call it every few seconds, so it is neither
 * rate limited nor traced, and it answers with nothing but whether it can work.
 */
export const healthzRoute = Effect.service(Database).pipe(
  Effect.map((db) =>
    HttpRouter.add(
      'GET',
      '/healthz',
      Effect.gen(function* () {
        const ready = yield* db.execute(sql`select 1`).pipe(
          Effect.as(true),
          Effect.catchCause(() => Effect.succeed(false)),
        );
        yield* recordDatabaseReady(ready);
        return HttpServerResponse.jsonUnsafe(
          { status: ready ? 'ok' : 'unavailable' },
          { status: ready ? 200 : 503 },
        );
      }),
    ),
  ),
  Layer.unwrap,
);
