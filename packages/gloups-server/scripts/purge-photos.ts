/**
 * Removes the photos nothing points at any more: a meal deleted before the
 * file went with it, or a person who left before their folder did.
 *
 *   pnpm --filter @mioum/api purge:photos            (reads and reports)
 *   pnpm --filter @mioum/api purge:photos -- --apply
 */
import 'dotenv/config';
import { readdir, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { PrismaService } from '../src/prisma/prisma.service';

const apply = process.argv.includes('--apply');

async function main(): Promise<void> {
  const prisma = new PrismaService();
  const root = resolve(process.env.MIOUM_PHOTO_DIR ?? '.photos');

  const users = new Set((await prisma.user.findMany({ select: { id: true } })).map((user) => user.id));
  const keys = new Set(
    (await prisma.mealPhoto.findMany({ select: { key: true } })).map((photo) => photo.key),
  );

  let orphans = 0;
  let bytes = 0;
  for (const folder of await readdir(root).catch(() => [] as string[])) {
    const dir = join(root, folder);
    if (!(await stat(dir)).isDirectory()) continue;

    if (!users.has(folder)) {
      const files = await readdir(dir);
      for (const file of files) bytes += (await stat(join(dir, file))).size;
      orphans += files.length;
      console.log(`${folder}: personne partie, ${files.length} fichiers`);
      if (apply) await rm(dir, { recursive: true, force: true });
      continue;
    }

    for (const file of await readdir(dir)) {
      // A smaller copy lives as long as the photo it was made from.
      const key = `${folder}/${file}`.replace(/\.w\d+\.jpg$/, '');
      if (keys.has(key)) continue;
      bytes += (await stat(join(dir, file))).size;
      orphans += 1;
      console.log(`${key}: aucun repas`);
      if (apply) await rm(join(dir, file), { force: true });
    }
  }

  console.log(
    `${orphans} fichiers, ${(bytes / 1024 / 1024).toFixed(1)} Mo ${apply ? 'supprimés' : 'à supprimer, relance avec --apply'}.`,
  );
  await prisma.$disconnect();
}

void main();
