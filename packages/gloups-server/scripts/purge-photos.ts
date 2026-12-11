/**
 * Removes the photos nothing points at any more: a meal deleted before the
 * file went with it, or a person who left before their folder did.
 *
 *   bun run --filter @gloups/server purge:photos            (reads and reports)
 *   bun run --filter @gloups/server purge:photos -- --apply
 */
import { BunServices } from '@effect/platform-bun';
import { Array as Arr, Config, Console, Effect, FileSystem, Path, String as Str } from 'effect';
import { Database } from '../src/db/database';
import { scriptDatabaseLayer } from './script-database';

const apply = process.argv.includes('--apply');

const main = Effect.gen(function* () {
  const db = yield* Database;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const photoDir = yield* Config.String('GLOUPS_PHOTO_DIR').pipe(Config.withDefault('.photos'));
  const root = path.resolve(photoDir);

  const userRows = yield* db.query.user.findMany({ columns: { id: true } });
  const users = new Set(Arr.map(userRows, (user) => user.id));
  const photoRows = yield* db.query.mealPhoto.findMany({ columns: { key: true } });
  const keys = new Set(Arr.map(photoRows, (photo) => photo.key));
  const sizeOf = (file: string) => fs.stat(file).pipe(Effect.map((info) => Number(info.size)));

  let orphans = 0;
  let bytes = 0;
  const folders = yield* fs.readDirectory(root).pipe(Effect.orElseSucceed((): string[] => []));
  for (const folder of folders) {
    const dir = path.join(root, folder);
    if ((yield* fs.stat(dir)).type !== 'Directory') continue;

    if (!users.has(folder)) {
      const files = yield* fs.readDirectory(dir);
      for (const file of files) bytes += yield* sizeOf(path.join(dir, file));
      orphans += files.length;
      yield* Console.log(`${folder}: personne partie, ${files.length} fichiers`);
      if (apply) yield* fs.remove(dir, { recursive: true, force: true });
      continue;
    }

    for (const file of yield* fs.readDirectory(dir)) {
      // A smaller copy lives as long as the photo it was made from.
      const key = Str.replace(`${folder}/${file}`, /\.w\d+\.jpg$/, '');
      if (keys.has(key)) continue;
      bytes += yield* sizeOf(path.join(dir, file));
      orphans += 1;
      yield* Console.log(`${key}: aucun repas`);
      if (apply) yield* fs.remove(path.join(dir, file), { force: true });
    }
  }

  yield* Console.log(
    `${orphans} fichiers, ${(bytes / 1024 / 1024).toFixed(1)} Mo ${apply ? 'supprimés' : 'à supprimer, relance avec --apply'}.`,
  );
});

await main.pipe(Effect.provide([scriptDatabaseLayer, BunServices.layer]), Effect.runPromise);
