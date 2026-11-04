/**
 * Repairs the lines a broken table grounded to nothing: a food with grams and
 * no calories is a food the table said was empty. Each is matched again by
 * name, refigured from the mended table, and its meal summed again.
 *
 *   bun run --filter @mioum/api reground:zero            (reads and reports)
 *   bun run --filter @mioum/api reground:zero -- --apply
 */
import { eq } from 'drizzle-orm';
import { meal, mealItem } from '../src/db/schema';
import { Effect } from 'effect';
import { withDatabase, type Database } from '../src/db/database';
import { ConfigService } from '../src/config';
import { search } from '../src/analysis/ciqual';

const apply = process.argv.includes('--apply');

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

async function main(db: Database): Promise<void> {
  const empty = await Effect.runPromise(
    db.query.mealItem.findMany({
      where: { kcal: 0, grams: { gt: 0 } },
    }),
  );

  let mended = 0;
  for (const item of empty) {
    const food = search(item.name, 1)[0];
    if (food === undefined || item.grams === null) continue;

    const share = item.grams / 100;
    const figures = {
      kcal: Math.round(food.kcal * share),
      proteinG: round1(food.proteinG * share),
      carbG: round1(food.carbG * share),
      fatG: round1(food.fatG * share),
      fiberG: round1(food.fiberG * share),
      alcoholG: round1(food.alcoholG * share),
    };
    console.log(`${item.name} ${item.grams} g: 0 -> ${figures.kcal} kcal (${food.name})`);
    mended += 1;
    if (!apply) continue;

    await Effect.runPromise(
      db.transaction((tx) =>
        Effect.gen(function* () {
          yield* tx.select({ id: meal.id }).from(meal).where(eq(meal.id, item.mealId)).for('update');
          const current = yield* tx.query.meal.findFirst({
            where: { id: item.mealId },
            with: { items: true },
          });
          if (!current || !current.items.some((line) => line.id === item.id && line.kcal === 0)) return;

          yield* tx.update(mealItem).set(figures).where(eq(mealItem.id, item.id));
          const lines = current.items.map((line) =>
            line.id === item.id ? { ...line, ...figures } : line,
          );
          const sum = (pick: (line: (typeof lines)[number]) => number) =>
            lines.reduce((total, line) => total + pick(line), 0);
          const totalKcal = Math.round(sum((line) => line.kcal));
          const ratio = current.totalKcal === 0 ? 1 : totalKcal / current.totalKcal;
          yield* tx
            .update(meal)
            .set({
              totalKcal,
              kcalLow: Math.round(current.kcalLow * ratio),
              kcalHigh: Math.round(current.kcalHigh * ratio),
              proteinG: round1(sum((line) => line.proteinG)),
              carbG: round1(sum((line) => line.carbG)),
              fatG: round1(sum((line) => line.fatG)),
              fiberG: round1(sum((line) => line.fiberG)),
              alcoholG: round1(sum((line) => line.alcoholG)),
            })
            .where(eq(meal.id, item.mealId));
        }),
      ),
    );
  }

  console.log(`${mended} lignes ${apply ? 'réparées' : 'à réparer, relance avec --apply'}.`);
}

void withDatabase(new ConfigService().getOrThrow('DATABASE_URL'), main);
