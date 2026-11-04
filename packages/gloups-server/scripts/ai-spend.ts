/**
 * What the model has cost, by purpose and by person, so the price of opening
 * the app to people who have not agreed to pay for it can be read rather than
 * guessed.
 *
 *   bun run --filter @mioum/api spend -- 30
 */

import { Effect } from 'effect';
import { withDatabase, type Database } from '../src/db/database';
import { ConfigService } from '../src/config';
async function main(db: Database): Promise<void> {
  const days = Number(process.argv[2] ?? '30');
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const calls = await Effect.runPromise(
    db.query.aiSpend.findMany({ where: { createdAt: { gte: since } } }),
  );
  if (calls.length === 0) {
    console.log(`Rien depuis ${days} jours.`);
    return;
  }

  const total = calls.reduce((sum, call) => sum + call.costUsd, 0);
  console.log(`${calls.length} appels, ${total.toFixed(2)} $ sur ${days} jours\n`);

  const byPurpose = new Map<string, { calls: number; usd: number; ms: number }>();
  for (const call of calls) {
    const line = byPurpose.get(call.purpose) ?? { calls: 0, usd: 0, ms: 0 };
    line.calls += 1;
    line.usd += call.costUsd;
    line.ms += call.durationMs;
    byPurpose.set(call.purpose, line);
  }

  console.log('par usage');
  for (const [purpose, line] of [...byPurpose].sort((a, b) => b[1].usd - a[1].usd)) {
    console.log(
      `  ${purpose.padEnd(12)} ${String(line.calls).padStart(5)} appels  ` +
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

  console.log('\npar personne');
  for (const [user, line] of [...byUser].sort((a, b) => b[1].usd - a[1].usd).slice(0, 10)) {
    const perDay = line.usd / days;
    console.log(
      `  ${user.slice(0, 12).padEnd(14)} ${String(line.calls).padStart(5)} appels  ` +
        `${line.usd.toFixed(2)} $  ${(perDay * 30).toFixed(2)} $ par mois à ce rythme`,
    );
  }
}

void withDatabase(new ConfigService().getOrThrow('DATABASE_URL'), main);
