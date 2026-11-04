/**
 * Folds days already logged into the occasions they really were.
 *
 * Meals used to be created one per analysis, so a dinner and the square of
 * chocolate that followed it are two entries. Review the dry run with
 * explicit time windows before applying changes to the journal.
 *
 * Reads only, unless told otherwise:
 *   bun run --filter @mioum/api merge:occasions --same-occasion-minutes N --aperitif-minutes N
 * Add --apply to write changes or --days N to limit the scan.
 */
import { eq } from 'drizzle-orm';
import { meal as mealsTable, mealItem, mealPhoto } from '../src/db/schema';
import { Data, Effect } from 'effect';
import { withDatabase, type Database } from '../src/db/database';
import { ConfigService } from '../src/config';
import { parseArgs } from 'node:util';

class MissingMergeTarget extends Data.TaggedError('MissingMergeTarget')<{ readonly message: string }> {}

const { values } = parseArgs({
  options: {
    apply: { type: 'boolean', default: false },
    days: { type: 'string', default: '3650' },
    'same-occasion-minutes': { type: 'string' },
    'aperitif-minutes': { type: 'string' },
  },
});

function positiveNumber(value: string | undefined, flag: string): number {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0)
    throw new Error(`Provide a positive number for --${flag}`);
  return number;
}

const apply = values.apply;
const days = positiveNumber(values.days, 'days');
const sameOccasionMinutes = positiveNumber(values['same-occasion-minutes'], 'same-occasion-minutes');
const aperitifMinutes = positiveNumber(values['aperitif-minutes'], 'aperitif-minutes');

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function clock(date: Date): string {
  return date.toISOString().slice(0, 16).replace('T', ' ');
}

async function main(db: Database): Promise<void> {
  const since = new Date(Date.now() - days * 86_400_000);

  const users = await Effect.runPromise(
    db.query.user.findMany({ columns: { id: true, installationId: true } }),
  );
  let absorbed = 0;

  for (const user of users) {
    const meals = await Effect.runPromise(
      db.query.meal.findMany({
        where: { userId: user.id, status: 'ANALYZED', eatenAt: { gte: since } },
        with: { items: { orderBy: { position: 'asc' } }, photos: true },
        orderBy: { eatenAt: 'asc' },
      }),
    );
    if (meals.length === 0) continue;

    let open = meals[0];
    const lines: string[] = [];

    for (const meal of meals.slice(1)) {
      const minutes = (meal.eatenAt.getTime() - open.eatenAt.getTime()) / 60_000;
      const sameMoment = meal.mealType === open.mealType;
      const swallowsAperitif = open.mealType === 'SNACK' && minutes <= aperitifMinutes;
      const joins =
        minutes <= sameOccasionMinutes && (sameMoment || meal.mealType === 'SNACK' || swallowsAperitif);

      if (!joins) {
        open = meal;
        continue;
      }

      const named = meal.totalKcal > open.totalKcal ? meal.title : open.title;
      lines.push(`  ${clock(meal.eatenAt)}  ${meal.title} (${meal.totalKcal} kcal) -> ${named}`);
      absorbed += 1;

      if (apply) {
        open = await Effect.runPromise(
          db.transaction((tx) =>
            Effect.gen(function* () {
              const from = yield* tx.$count(mealItem, eq(mealItem.mealId, open.id));
              for (const [index, item] of meal.items.entries()) {
                yield* tx
                  .update(mealItem)
                  .set({ mealId: open.id, position: from + index })
                  .where(eq(mealItem.id, item.id));
              }
              yield* tx
                .update(mealsTable)
                .set({
                  title: named,
                  mealType: swallowsAperitif ? meal.mealType : open.mealType,
                  totalKcal: open.totalKcal + meal.totalKcal,
                  kcalLow: open.kcalLow + meal.kcalLow,
                  kcalHigh: open.kcalHigh + meal.kcalHigh,
                  proteinG: round1(open.proteinG + meal.proteinG),
                  carbG: round1(open.carbG + meal.carbG),
                  fatG: round1(open.fatG + meal.fatG),
                  fiberG: round1(open.fiberG + meal.fiberG),
                  alcoholG: round1(open.alcoholG + meal.alcoholG),
                })
                .where(eq(mealsTable.id, open.id));
              yield* tx.update(mealPhoto).set({ mealId: open.id }).where(eq(mealPhoto.mealId, meal.id));
              yield* tx.delete(mealsTable).where(eq(mealsTable.id, meal.id));

              const merged = yield* tx.query.meal.findFirst({
                where: { id: open.id },
                with: { items: { orderBy: { position: 'asc' } }, photos: true },
              });
              if (!merged)
                return yield* new MissingMergeTarget({ message: 'Meal to merge into no longer exists' });
              return merged;
            }),
          ),
        );
      } else {
        open = {
          ...open,
          totalKcal: open.totalKcal + meal.totalKcal,
          kcalLow: open.kcalLow + meal.kcalLow,
          kcalHigh: open.kcalHigh + meal.kcalHigh,
        };
      }
    }

    if (lines.length > 0) {
      console.log(`${user.installationId}: ${lines.length} repas absorbés`);
      for (const line of lines) console.log(line);
    }
  }

  console.log(
    apply
      ? `${absorbed} repas fusionnés.`
      : `${absorbed} repas seraient fusionnés. Relance avec --apply pour les écrire.`,
  );
}

void withDatabase(new ConfigService().getOrThrow('DATABASE_URL'), main);
