import * as Cloudflare from '@alchemy.run/cloudflare';
import { EstimateCache } from '@gloups/domain/Ai/EstimateCache';
import { Estimated } from '@gloups/domain/Ai/Estimation';
import { RuntimeContext } from 'alchemy';
import { Cause, Effect, Layer, Option, Schema } from 'effect';
import { recordFailure } from '../Telemetry/Metrics.ts';
import { LibraryDb } from './LibraryDb.ts';

const Kept = Schema.fromJsonString(Estimated);
const decode = Schema.decodeUnknownOption(Kept);
const encode = Schema.encodeEffect(Kept);

/** The copies only save time and money: when they cannot be had, the answer still can. */
const failed = (defect: unknown) => recordFailure('estimate-cache', Cause.die(defect));

export const EstimateCacheLive = Layer.effect(
  EstimateCache,
  Effect.gen(function* () {
    const db = yield* Cloudflare.D1.QueryDatabase(LibraryDb);
    // Bindings ask for the runtime in their types alone.
    const runtime = yield* Layer.build(RuntimeContext.phantom);
    return EstimateCache.of({
      read: (key) =>
        db
          .prepare('SELECT estimated FROM estimate WHERE key = ?')
          .bind(key)
          .first<string>('estimated')
          .pipe(
            Effect.map(decode),
            Effect.catchDefect((defect) => Effect.as(failed(defect), Option.none())),
            Effect.provideContext(runtime),
          ),
      write: (key, value) =>
        encode(value).pipe(
          Effect.orDie,
          Effect.flatMap((estimated) =>
            db
              .prepare(
                `INSERT INTO estimate (key, estimated) VALUES (?, ?)
                 ON CONFLICT (key) DO UPDATE SET estimated = excluded.estimated`,
              )
              .bind(key, estimated)
              .run(),
          ),
          Effect.asVoid,
          Effect.catchDefect(failed),
          Effect.provideContext(runtime),
        ),
    });
  }),
);
