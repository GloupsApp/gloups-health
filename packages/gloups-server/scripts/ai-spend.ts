/**
 * What the model has cost, by purpose and by person, so the price of opening
 * the app to people who have not agreed to pay for it can be read rather than
 * guessed.
 *
 *   bun run --filter @gloups/server spend -- 30
 */

import { Array as Arr, Clock, Console, DateTime, Effect, String as Str } from 'effect';
import { Database } from '../src/db/database';
import { scriptDatabaseLayer } from './script-database';

const main = Effect.gen(function* () {
  const db = yield* Database;
  const days = Number(process.argv[2] ?? '30');
  const now = yield* Clock.currentTimeMillis;
  const since = DateTime.toDateUtc(DateTime.makeUnsafe(now - days * 24 * 60 * 60 * 1000));

  const calls = yield* db.query.aiSpend.findMany({ where: { createdAt: { gte: since } } });
  if (calls.length === 0) {
    yield* Console.log(`Rien depuis ${days} jours.`);
    return;
  }

  const total = Arr.reduce(calls, 0, (sum, call) => sum + call.costUsd);
  yield* Console.log(`${calls.length} appels, ${total.toFixed(2)} $ sur ${days} jours\n`);

  const byPurpose = new Map<string, { calls: number; usd: number; ms: number }>();
  for (const call of calls) {
    const line = byPurpose.get(call.purpose) ?? { calls: 0, usd: 0, ms: 0 };
    line.calls += 1;
    line.usd += call.costUsd;
    line.ms += call.durationMs;
    byPurpose.set(call.purpose, line);
  }

  yield* Console.log('par usage');
  for (const [purpose, line] of [...byPurpose].sort((a, b) => b[1].usd - a[1].usd)) {
    yield* Console.log(
      `  ${Str.padEnd(purpose, 12)} ${Str.padStart(String(line.calls), 5)} appels  ` +
        `${line.usd.toFixed(2)} $  ${(line.usd / line.calls).toFixed(4)} $ par appel  ` +
        `${Math.round(line.ms / line.calls / 1000)} s`,
    );
  }

  const byUser = new Map<string, { calls: number; usd: number }>();
  for (const call of calls) {
    const key = call.userId ?? 'sans compte';
    const line = byUser.get(key) ?? { calls: 0, usd: 0 };
    line.calls += 1;
    line.usd += call.costUsd;
    byUser.set(key, line);
  }

  yield* Console.log('\npar personne');
  for (const [user, line] of [...byUser].sort((a, b) => b[1].usd - a[1].usd).slice(0, 10)) {
    const perDay = line.usd / days;
    yield* Console.log(
      `  ${Str.padEnd(Str.slice(user, 0, 12), 14)} ${Str.padStart(String(line.calls), 5)} appels  ` +
        `${line.usd.toFixed(2)} $  ${(perDay * 30).toFixed(2)} $ par mois à ce rythme`,
    );
  }
});

await main.pipe(Effect.provide(scriptDatabaseLayer), Effect.runPromise);
