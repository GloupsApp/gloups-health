import * as NodeServices from '@effect/platform-node/NodeServices';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Path from 'effect/Path';
import * as Str from 'effect/String';

/** Every way a module names another: `from 'x'`, `import 'x'` and `import('x')`. */
const IMPORTS = /(?:^(?:import|export)\b(?:[^'"=;]*\bfrom)?\s*|\bimport\(\s*)['"]([^'"]+)['"]/gm;

/** The packages these modules reach outside the domain, as `file imports package`. */
const outsideOf = (modules: readonly { readonly file: string; readonly text: string }[]) =>
  Arr.flatMap(modules, ({ file, text }) =>
    Arr.flatMap(Arr.fromIterable(Str.matchAll(text, IMPORTS)), ([, target = '']) =>
      /^(\.{1,2}\/|effect(\/|$)|@alchemy\.run\/domain(\/|$))/.test(target) ? [] : [`${file} imports ${target}`],
    ),
  );

const sources = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = path.join(import.meta.dirname, '../src');
  const listed = yield* fs.readDirectory(root, { recursive: true });
  return yield* Effect.forEach(
    Arr.filter(listed, Str.endsWith('.ts')),
    (file) => fs.readFileString(path.join(root, file)).pipe(Effect.map((text) => ({ file, text }))),
    { concurrency: 'unbounded' },
  );
}).pipe(Effect.provide(NodeServices.layer));

describe('the domain', () => {
  it.effect('imports nothing but effect and the domain framework', () =>
    Effect.gen(function* () {
      const modules = yield* sources;
      expect(modules.length).toBeGreaterThan(0);
      expect(outsideOf(modules)).toEqual([]);
    }),
  );

  it('would notice a package slipped in, however it is imported', () => {
    const text = Arr.join(
      [
        "import * as Effect from 'effect/Effect';",
        "import * as Domain from '@alchemy.run/domain';",
        "import { a } from './a.ts';",
        "import {\n  b,\n} from 'effective';",
        "import 'node:fs';",
        "export * from '@alchemy.run/cloudflare';",
        "const c = import('@gloups/contracts');",
        '/** Taking "a" from "b" is no import. */',
      ],
      '\n',
    );
    expect(outsideOf([{ file: 'one.ts', text }])).toEqual([
      'one.ts imports effective',
      'one.ts imports node:fs',
      'one.ts imports @alchemy.run/cloudflare',
      'one.ts imports @gloups/contracts',
    ]);
  });

  it.effect('keeps the rules clear of the model, and of any clock or chance of their own', () =>
    Effect.gen(function* () {
      const modules = yield* sources;
      const rules = Arr.filter(modules, ({ file }) => Str.startsWith(file, 'rules/'));
      const impure = Arr.filter(rules, ({ text }) =>
        /from '\.\.\/|@alchemy\.run|\bnow(Unsafe|AsDate)?\(|Date\.now|new Date\(\)|DateTime\.now|Clock\.|Random\.|Math\.random/.test(
          text,
        ),
      );
      expect(Arr.map(impure, ({ file }) => file)).toEqual([]);
    }),
  );
});
