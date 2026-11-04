/**
 * What the estimates get wrong, measured against the corrections people made
 * by hand. No kitchen scale, no reference set: the journal already holds the
 * only ground truth this app gets for free.
 *
 *   pnpm --filter @mioum/api portions
 */
import 'dotenv/config';
import { PrismaService } from '../src/prisma/prisma.service';
import { learnedPortions } from '../src/analysis/portions';

function percent(value: number): string {
  return `${value > 0 ? '+' : ''}${Math.round(value * 100)}%`;
}

async function main(): Promise<void> {
  const prisma = new PrismaService();
  const users = await prisma.user.findMany({ select: { id: true, installationId: true } });

  for (const user of users) {
    const fixes = await prisma.portionFix.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    if (fixes.length === 0) continue;

    const resized = fixes.filter((fix) => fix.realQuantity > 0);
    const dropped = fixes.length - resized.length;

    console.log(`\n${user.installationId}: ${fixes.length} rectifications`);

    for (const source of ['PHOTO', 'TEXT', 'VOICE', 'BARCODE', 'MANUAL'] as const) {
      const group = resized.filter((fix) => fix.source === source);
      if (group.length === 0) continue;

      // How far the estimate sat from what the person said, as a ratio, so an
      // overshoot on a big portion weighs the same as one on a small portion.
      const drift =
        group.reduce((total, fix) => total + (fix.saidQuantity / fix.realQuantity - 1), 0) /
        group.length;
      const spread =
        group.reduce((total, fix) => total + Math.abs(fix.saidQuantity / fix.realQuantity - 1), 0) /
        group.length;

      console.log(
        `  ${source.toLowerCase().padEnd(8)} ${String(group.length).padStart(3)} portions  ` +
          `biais ${percent(drift).padStart(5)}  écart moyen ${percent(spread).padStart(5)}`,
      );
    }

    if (dropped > 0) console.log(`  ${dropped} aliments retirés du repas`);

    const learned = learnedPortions(resized, 20);
    if (learned.length > 0) {
      console.log('  ce qu\'elle sert vraiment:');
      for (const portion of learned) {
        console.log(
          `    ${portion.name}: ${portion.quantity} ${portion.unit}` +
            ` (le modèle dit ${percent(portion.drift - 1)}, ${portion.times} fois)`,
        );
      }
    }
  }

  await prisma.$disconnect();
}

void main();
