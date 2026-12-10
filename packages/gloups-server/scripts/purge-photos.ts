/**
 * Removes the photos nothing points at any more: a meal deleted before the
 * file went with it, or a person who left before their folder did.
 *
 *   bun run --filter @gloups/server purge:photos            (reads and reports)
 *   bun run --filter @gloups/server purge:photos -- --apply
 */
import { Effect } from 'effect';
import { withDatabase, type Database } from '../src/db/database';
import { readdir, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const apply = process.argv.includes('--apply');

async function main(db: Database['Service']): Promise<void> {
  const root = resolve(process.env.GLOUPS_PHOTO_DIR ?? '.photos');

  const users = new Set(
    (await Effect.runPromise(db.query.user.findMany({ columns: { id: true } }))).map((user) => user.id),
  );
  const keys = new Set(
    (await Effect.runPromise(db.query.mealPhoto.findMany({ columns: { key: true } }))).map(
      (photo) => photo.key,
    ),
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
}

await withDatabase(main);
