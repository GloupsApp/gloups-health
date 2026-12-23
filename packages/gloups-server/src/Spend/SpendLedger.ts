import * as Cloudflare from '@alchemy.run/cloudflare';
import { SpendLedger } from '@gloups/domain/Ai/SpendLedger';
import { RuntimeContext } from 'alchemy';
import { Cause, Clock, Effect, Layer } from 'effect';
import { AccountsDb } from '../Identity/AccountsDb.ts';
import { recordFailure } from '../Telemetry/Metrics.ts';

/** One row for each call to the model. */
export const SpendLedgerLive = Layer.effect(
  SpendLedger,
  Effect.gen(function* () {
    const db = yield* Cloudflare.D1.QueryDatabase(AccountsDb);
    // Bindings ask for the runtime in their types alone.
    const runtime = yield* Layer.build(RuntimeContext.phantom);
    // The account may have gone while the model answered: its spending still counts, as nobody's.
    const insert = db.prepare(
      `INSERT INTO ai_spend
         (id, "userId", purpose, model, "inputTokens", "outputTokens", "cachedTokens",
          "cacheWriteTokens", "costUsd", "durationMs", "createdAt")
       VALUES (lower(hex(randomblob(16))), (SELECT id FROM "user" WHERE id = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    return SpendLedger.of({
      record: (spend) =>
        Clock.currentTimeMillis.pipe(
          Effect.flatMap((now) =>
            insert
              .bind(
                spend.person,
                spend.purpose,
                spend.model,
                spend.inputTokens,
                spend.outputTokens,
                spend.cachedTokens,
                spend.cacheWriteTokens,
                spend.costUsd,
                Math.round(spend.durationMs),
                now,
              )
              .run(),
          ),
          Effect.asVoid,
          Effect.catchDefect((defect) => recordFailure('spend-ledger', Cause.die(defect))),
          Effect.provideContext(runtime),
        ),
    });
  }),
);
