import { BunServices } from '@effect/platform-bun';
import { describe, expect, it } from 'bun:test';
import { Array as Arr, Effect, FileSystem, Path, String as Str } from 'effect';
import type { PlatformError } from 'effect/PlatformError';

const source = import.meta.dirname;
/** Every context that follows the layers. A new one joins this list as it moves. */
const CONTEXTS = ['planning', 'catalog', 'progress', 'account', 'logging', 'coaching'];

function run<A>(effect: Effect.Effect<A, PlatformError, FileSystem.FileSystem | Path.Path>) {
  return Effect.runPromise(effect.pipe(Effect.provide(BunServices.layer)));
}

function isSource(file: string) {
  return Str.endsWith(file, '.ts') && !Str.endsWith(file, '.spec.ts');
}

function imports(context: string, folder: string) {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const listed = yield* fs.readDirectory(path.join(source, context, folder));
    const found = yield* Effect.forEach(
      Arr.filter(listed, isSource),
      (file) =>
        Effect.gen(function* () {
          const filePath = path.join(source, context, folder, file);
          const text = yield* fs.readFileString(filePath, 'utf8');
          return Arr.map(Arr.fromIterable(Str.matchAll(text, /from '([^']+)'/g)), ([, target = '']) => ({
            file: `${context}/${folder}/${file}`,
            target: Str.startsWith(target, '.')
              ? path.relative(source, path.resolve(path.dirname(filePath), target))
              : target,
          }));
        }),
      { concurrency: 1 },
    );
    return Arr.flatten(found);
  });
}

function outsideOf(context: string, folder: string, allowed: string[]) {
  return imports(context, folder).pipe(
    Effect.map((found) =>
      Arr.map(
        Arr.filter(found, ({ target }) => !Arr.some(allowed, (prefix) => Str.startsWith(target, prefix))),
        ({ file, target }) => `${file} imports ${target}`,
      ),
    ),
  );
}

describe.each(CONTEXTS)('the dependency rule in %s', (context) => {
  const domain = ['effect', '@gloups/contracts', `${context}/domain/`, 'shared/domain/'];

  it('keeps the domain free of everything but itself', () =>
    run(
      Effect.gen(function* () {
        const outside = yield* outsideOf(context, 'domain', domain);
        expect(outside).toEqual([]);
      }),
    ));

  it('keeps the application away from the database and HTTP', () =>
    run(
      Effect.gen(function* () {
        const outside = yield* outsideOf(context, 'application', [...domain, `${context}/application/`]);
        expect(outside).toEqual([]);
      }),
    ));

  it('keeps the routes away from the adapters', () =>
    run(
      Effect.gen(function* () {
        const found = yield* imports(context, 'http');
        const adapters = Arr.filter(found, ({ target }) => Str.includes(target, '/infrastructure/'));
        expect(adapters).toEqual([]);
      }),
    ));

  it('leaves HTTP to the routes', () =>
    run(
      Effect.gen(function* () {
        const found = yield* imports(context, 'infrastructure');
        const http = Arr.filter(found, ({ target }) => /(^|\/)http\//.test(target));
        expect(http).toEqual([]);
      }),
    ));
});

/** Where no service can reach: a hook Drizzle calls, and a schema built at import. */
const BEYOND_THE_SERVICES = ['account/http/profile.api.ts', 'db/schema.ts'];

describe('time and chance', () => {
  it('come from the Clock and Random services, so a test can move them', () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const listed = yield* fs.readDirectory(source, { recursive: true });
        const candidates = Arr.filter(
          Arr.filter(listed, isSource),
          (file) => !Arr.contains(BEYOND_THE_SERVICES, file),
        );
        const direct = yield* Effect.filter(
          candidates,
          (file) =>
            fs
              .readFileString(path.join(source, file), 'utf8')
              .pipe(Effect.map((text) => /new Date\(\)|Date\.now\(\)|Math\.random\(\)/.test(text))),
          { concurrency: 1 },
        );

        expect(direct).toEqual([]);
      }),
    ));
});
