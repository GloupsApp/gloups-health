/**
 * What the estimates get wrong, measured against the corrections people made
 * by hand. No kitchen scale, no reference set: the journal already holds the
 * only ground truth this app gets for free.
 *
 *   bun run --filter @gloups/server portions
 */
import { Array as Arr, Console, Effect, String as Str } from 'effect';
import { Database } from '../src/db/database';
import { learnedPortions } from '../src/logging/domain/portions';
import { scriptDatabaseLayer } from './script-database';

function percent(value: number): string {
  return `${value > 0 ? '+' : ''}${Math.round(value * 100)}%`;
}

const main = Effect.gen(function* () {
  const db = yield* Database;
  const users = yield* db.query.user.findMany({ columns: { id: true } });

  for (const user of users) {
    const fixes = yield* db.query.portionFix.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      limit: 200,
    });
    if (fixes.length === 0) continue;

    const resized = Arr.filter(fixes, (fix) => fix.realQuantity > 0);
    const dropped = fixes.length - resized.length;

    yield* Console.log(`\n${user.id}: ${fixes.length} rectifications`);

    for (const source of ['photo', 'text', 'voice', 'barcode', 'manual'] as const) {
      const group = Arr.filter(resized, (fix) => fix.source === source);
      if (group.length === 0) continue;

      // How far the estimate sat from what the person said, as a ratio, so an
      // overshoot on a big portion weighs the same as one on a small portion.
      const drift =
        Arr.reduce(group, 0, (total, fix) => total + (fix.saidQuantity / fix.realQuantity - 1)) / group.length;
      const spread =
        Arr.reduce(group, 0, (total, fix) => total + Math.abs(fix.saidQuantity / fix.realQuantity - 1)) /
        group.length;

      yield* Console.log(
        `  ${Str.padEnd(Str.toLowerCase(source), 8)} ${Str.padStart(String(group.length), 3)} portions  ` +
          `biais ${Str.padStart(percent(drift), 5)}  écart moyen ${Str.padStart(percent(spread), 5)}`,
      );
    }

    if (dropped > 0) yield* Console.log(`  ${dropped} aliments retirés du repas`);

    const learned = learnedPortions(resized, 20);
    if (learned.length > 0) {
      yield* Console.log("  ce qu'elle sert vraiment:");
      for (const portion of learned) {
        yield* Console.log(
          `    ${portion.name}: ${portion.quantity} ${portion.unit}` +
            ` (le modèle dit ${percent(portion.drift - 1)}, ${portion.times} fois)`,
        );
      }
    }
  }
});

await main.pipe(Effect.provide(scriptDatabaseLayer), Effect.runPromise);
