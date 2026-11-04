/**
 * Repairs the lines a broken table grounded to nothing: a food with grams and
 * no calories is a food the table said was empty. Each is matched again by
 * name, refigured from the mended table, and its meal summed again.
 *
 *   pnpm --filter @mioum/api reground:zero            (reads and reports)
 *   pnpm --filter @mioum/api reground:zero -- --apply
 */
import 'dotenv/config';
import { PrismaService } from '../src/prisma/prisma.service';
import { search } from '../src/analysis/ciqual';

const apply = process.argv.includes('--apply');

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

async function main(): Promise<void> {
  const prisma = new PrismaService();
  const empty = await prisma.mealItem.findMany({
    where: { kcal: 0, grams: { gt: 0 } },
    include: { meal: { include: { items: true } } },
  });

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

    const lines = item.meal.items.map((line) => (line.id === item.id ? { ...line, ...figures } : line));
    const sum = (pick: (line: (typeof lines)[number]) => number) =>
      lines.reduce((total, line) => total + pick(line), 0);
    const totalKcal = Math.round(sum((line) => line.kcal));
    const ratio = item.meal.totalKcal === 0 ? 1 : totalKcal / item.meal.totalKcal;

    await prisma.$transaction([
      prisma.mealItem.update({ where: { id: item.id }, data: figures }),
      prisma.meal.update({
        where: { id: item.meal.id },
        data: {
          totalKcal,
          kcalLow: Math.round(item.meal.kcalLow * ratio),
          kcalHigh: Math.round(item.meal.kcalHigh * ratio),
          proteinG: round1(sum((line) => line.proteinG)),
          carbG: round1(sum((line) => line.carbG)),
          fatG: round1(sum((line) => line.fatG)),
          fiberG: round1(sum((line) => line.fiberG)),
          alcoholG: round1(sum((line) => line.alcoholG)),
        },
      }),
    ]);
  }

  console.log(`${mended} lignes ${apply ? 'réparées' : 'à réparer, relance avec --apply'}.`);
  await prisma.$disconnect();
}

void main();
