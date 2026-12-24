import { expect, it } from 'bun:test';
import { BunServices } from '@effect/platform-bun';
import { Effect, FileSystem, Path } from 'effect';
import { ran } from './old-database.ts';

const ROOT = new URL('../../../../', import.meta.url).pathname;
const PATCHES = `${ROOT}packages/gloups-server/scripts/import-neon`;

/** What the two patches change. */
const CHANGED = [
  'alchemy.run.ts',
  'packages/gloups-server/src/Identity/AccountsDb.ts',
  'packages/gloups-server/src/Library/CatalogBucket.ts',
  'packages/gloups-server/src/Library/LibraryDb.ts',
  'packages/gloups-server/src/Photos/PhotosBucket.ts',
];

/** docs/cutover.md applies them, one deploy each, on a day when nothing should have to be worked out. */
it('the patches that empty the new server still apply, and keep the buckets', () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const copy = yield* fs.makeTempDirectoryScoped();
    for (const file of CHANGED) {
      yield* fs.makeDirectory(path.join(copy, path.dirname(file)), { recursive: true });
      yield* fs.copyFile(path.join(ROOT, file), path.join(copy, file));
    }
    for (const patch of ['empty-1.patch', 'empty-2.patch']) {
      const applied = yield* ran({ command: ['git', '-C', copy, 'apply', path.join(PATCHES, patch)] });
      expect(applied).toEqual({ code: 0, out: '' });
    }
    const read = (file: string) => fs.readFileString(path.join(copy, file));
    const [stack, photos, catalogue] = yield* Effect.all(
      [read('alchemy.run.ts'), read(CHANGED[4] ?? ''), read(CHANGED[2] ?? '')],
      { concurrency: 1 },
    );
    expect(stack).not.toContain('yield* GloupsWorker');
    expect(stack).not.toContain('yield* GloupsMy');
    for (const bucket of ['PhotosBucket', 'CatalogBucket']) expect(stack).toContain(`yield* ${bucket};`);
    for (const bucket of [photos, catalogue]) expect(bucket).toContain('.pipe(RemovalPolicy.protect());');
  }).pipe(Effect.scoped, Effect.provide(BunServices.layer), Effect.runPromise));
