/**
 * Folds days already logged into the occasions they really were.
 *
 * Meals used to be created one per analysis, so a dinner and the square of
 * chocolate that followed it are two entries. This applies the rule the app
 * now applies as it goes, to what is already in the journal.
 *
 * Reads only, unless told otherwise:
 *   pnpm --filter @mioum/api merge:occasions
 *   pnpm --filter @mioum/api merge:occasions -- --apply --days 60
 */
import 'dotenv/config';
import { PrismaService } from '../src/prisma/prisma.service';
import { APERITIF_MINUTES, SAME_OCCASION_MINUTES } from '../src/meals/occasion';

const apply = process.argv.includes('--apply');
const daysArgument = process.argv.indexOf('--days');
const days = daysArgument === -1 ? 3650 : Number(process.argv[daysArgument + 1] ?? '3650');

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function clock(date: Date): string {
  return date.toISOString().slice(0, 16).replace('T', ' ');
}

async function main(): Promise<void> {
  const prisma = new PrismaService();
  const since = new Date(Date.now() - days * 86_400_000);

  const users = await prisma.user.findMany({ select: { id: true, installationId: true } });
  let absorbed = 0;

  for (const user of users) {
    const meals = await prisma.meal.findMany({
      where: { userId: user.id, status: 'ANALYZED', eatenAt: { gte: since } },
      include: { items: { orderBy: { position: 'asc' } }, photos: true },
      orderBy: { eatenAt: 'asc' },
    });
    if (meals.length === 0) continue;

    let open = meals[0];
    const lines: string[] = [];

    for (const meal of meals.slice(1)) {
      const minutes = (meal.eatenAt.getTime() - open.eatenAt.getTime()) / 60_000;
      const sameMoment = meal.mealType === open.mealType;
      const swallowsAperitif = open.mealType === 'SNACK' && minutes <= APERITIF_MINUTES;
      const joins =
        minutes <= SAME_OCCASION_MINUTES &&
        (sameMoment || meal.mealType === 'SNACK' || swallowsAperitif);

      if (!joins) {
        open = meal;
        continue;
      }

      const named = meal.totalKcal > open.totalKcal ? meal.title : open.title;
      lines.push(
        `  ${clock(meal.eatenAt)}  ${meal.title} (${meal.totalKcal} kcal) -> ${named}`,
      );
      absorbed += 1;

      if (apply) {
        const from = await prisma.mealItem.count({ where: { mealId: open.id } });
        await prisma.$transaction([
          ...meal.items.map((item, index) =>
            prisma.mealItem.update({
              where: { id: item.id },
              data: { mealId: open.id, position: from + index },
            }),
          ),
          prisma.meal.update({
            where: { id: open.id },
            data: {
              // An occasion is named after its main part, and an aperitif
              // becomes part of the meal rather than the other way round.
              title: meal.totalKcal > open.totalKcal ? meal.title : open.title,
              mealType: swallowsAperitif ? meal.mealType : open.mealType,
              totalKcal: open.totalKcal + meal.totalKcal,
              kcalLow: open.kcalLow + meal.kcalLow,
              kcalHigh: open.kcalHigh + meal.kcalHigh,
              proteinG: round1(open.proteinG + meal.proteinG),
              carbG: round1(open.carbG + meal.carbG),
              fatG: round1(open.fatG + meal.fatG),
              fiberG: round1(open.fiberG + meal.fiberG),
              alcoholG: round1(open.alcoholG + meal.alcoholG),
              // The photos come along, so nothing is left on disk with nothing
              // pointing at it.
              photos: {
                connect: meal.photos.map((photo) => ({ id: photo.id })),
              },
            },
          }),
          prisma.meal.delete({ where: { id: meal.id } }),
        ]);

        // The totals it now carries are the ones the next round must see.
        open = await prisma.meal.findFirstOrThrow({
          where: { id: open.id },
          include: { items: { orderBy: { position: 'asc' } }, photos: true },
        });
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

  await prisma.$disconnect();
}

void main();
