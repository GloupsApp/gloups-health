import { expect, it } from 'bun:test';
import { BunServices } from '@effect/platform-bun';
import { Array as Arr, Effect, FileSystem, Order, Path, pipe, Record as Rec, String as Str } from 'effect';
import { type Declaration, declaredBy } from '../stack.ts';
import { ran } from './old-database.ts';

const ROOT = new URL('../../../../', import.meta.url).pathname;
const PATCHES = `${ROOT}packages/gloups-server/scripts/import-neon`;

/** All that `alchemy.run.ts` is made of. */
const STACK = ['alchemy.run.ts', 'stacks', 'packages/gloups-server/src', 'packages/gloups-server/migrations'];

/** What production declares once these patches are applied, each with what a deploy may do to it. */
const patched = Effect.fnUntraced(function* (...patches: readonly string[]) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  // Without its links, or a module would be loaded once by each of its names.
  const copy = yield* Effect.flatMap(fs.makeTempDirectoryScoped(), fs.realPath);
  yield* fs.makeDirectory(path.join(copy, 'packages/gloups-server'), { recursive: true });
  yield* Effect.forEach(STACK, (part) => fs.copy(path.join(ROOT, part), path.join(copy, part)), { concurrency: 1 });
  yield* fs.symlink(path.join(ROOT, 'node_modules'), path.join(copy, 'node_modules'));
  for (const patch of patches) {
    const applied = yield* ran({ command: ['git', '-C', copy, 'apply', path.join(PATCHES, patch)] });
    expect(applied).toMatchObject({ code: 0, out: '' });
  }
  const { gloups }: { readonly gloups: Declaration } = yield* Effect.promise(() => import(path.join(copy, 'alchemy.run.ts')));
  const { actions, resources } = yield* declaredBy(gloups)('prod');
  return { names: [...Rec.keys(resources), ...Rec.keys(actions)], policies: Rec.map(resources, (one) => one.RemovalPolicy) };
});

/** The names docs/cutover.md tells the owner to expect in the plan of the second deploy. */
const expected = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const runbook = yield* fs.readFileString(`${ROOT}docs/cutover.md`);
  const [, list] = /It must delete (.*?)\*\*nothing\s+else\*\*/su.exec(runbook) ?? [];
  return Arr.map([...Str.matchAll(/`([^`]+)`/gu)(list ?? '')], ([, name]) => name ?? '');
});

/** docs/cutover.md applies them, one deploy each, on a day when nothing should have to be worked out. */
it('the patches that empty the new server still apply, and take away only what the runbook names', () =>
  Effect.gen(function* () {
    const before = yield* patched();
    const first = yield* patched('empty-1.patch');
    const second = yield* patched('empty-1.patch', 'empty-2.patch');
    const names = yield* expected;

    // The first only takes the protection off what the second removes, and puts it on what stays.
    expect(new Set(first.names)).toEqual(new Set(before.names));
    const guarded = (policies: typeof first.policies) => Rec.keys(Rec.filter(policies, (policy) => policy === 'protect'));
    expect(Arr.sort(guarded(first.policies), Order.String)).toEqual(['GloupsCatalog', 'GloupsPhotos']);

    expect(pipe(first.names, Arr.difference(second.names), Arr.sort(Order.String))).toEqual(Arr.sort(names, Order.String));
    expect(Arr.difference(second.names, first.names)).toEqual([]);
    expect(Arr.sort(guarded(second.policies), Order.String)).toEqual(['GloupsCatalog', 'GloupsPhotos']);
  }).pipe(Effect.scoped, Effect.provide(BunServices.layer), Effect.runPromise));
