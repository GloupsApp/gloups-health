import { describe, expect, it } from 'bun:test';
import { BunServices } from '@effect/platform-bun';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Path from 'effect/Path';
import * as Str from 'effect/String';

/** Every way a module names another: `from 'x'`, `import 'x'` and `import('x')`. */
const IMPORTS = /(?:^(?:import|export)\b(?:[^'"=;]*\bfrom)?\s*|\bimport\(\s*)['"]([^'"]+)['"]/gm;
/**
 * The model calls need the domain, Effect and the providers, one of which comes
 * as an adapter and the tag of its type. A database or a host is the server's.
 */
const ALLOWED = /^(\.{1,2}\/|effect(\/(?!(sql|cluster|workers|workflow)(\/|$))|$)|@effect\/ai-anthropic(\/|$)|@alchemy\.run\/cloudflare\/AI\/LanguageModel$|alchemy\/RuntimeContext$|@gloups\/domain\/)/;

interface Module {
  readonly file: string;
  readonly text: string;
}

/** What these modules reach that is not theirs to use, as `file imports package`. */
const forbiddenIn = (modules: readonly Module[]) =>
  Arr.flatMap(modules, ({ file, text }) =>
    Arr.flatMap(Arr.fromIterable(Str.matchAll(text, IMPORTS)), ([, target = '']) =>
      ALLOWED.test(target) ? [] : [`${file} imports ${target}`],
    ),
  );

const sources = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = path.join(import.meta.dir, '../src');
  const listed = yield* fs.readDirectory(root, { recursive: true });
  return yield* Effect.forEach(
    Arr.filter(listed, Str.endsWith('.ts')),
    (file) => fs.readFileString(path.join(root, file)).pipe(Effect.map((text): Module => ({ file, text }))),
    { concurrency: 'unbounded' },
  );
}).pipe(Effect.provide(BunServices.layer));

describe('the model calls', () => {
  it('reach no database, no route and no host', () =>
    Effect.gen(function* () {
      const modules = yield* sources;
      expect(modules.length).toBeGreaterThan(0);
      expect(forbiddenIn(modules)).toEqual([]);
    }).pipe(Effect.runPromise));

  it('would be caught reaching one, however it is imported', () => {
    const text = Arr.join(
      [
        "import * as Stream from 'effect/Stream';",
        "import { LanguageModel } from 'effect/ai';",
        "import { AnthropicClient } from '@effect/ai-anthropic';",
        "import { makeLanguageModelLayer } from '@alchemy.run/cloudflare/AI/LanguageModel';",
        "import { RuntimeContext } from 'alchemy/RuntimeContext';",
        "import { MealReader } from '@gloups/domain/Ai/MealReader';",
        "import table from '../data/ciqual.json';",
        "import {\n  SqlClient,\n} from 'effect/sql';",
        "import * as Workflow from 'effect/workflow/Workflow';",
        "import 'drizzle-orm';",
        "export * from '@alchemy.run/cloudflare';",
        "import { AI } from '@alchemy.run/cloudflare/Workers';",
        "import { Stage } from 'alchemy';",
        "const contracts = import('@gloups/contracts');",
      ],
      '\n',
    );
    expect(forbiddenIn([{ file: 'one.ts', text }])).toEqual([
      'one.ts imports effect/sql',
      'one.ts imports effect/workflow/Workflow',
      'one.ts imports drizzle-orm',
      'one.ts imports @alchemy.run/cloudflare',
      'one.ts imports @alchemy.run/cloudflare/Workers',
      'one.ts imports alchemy',
      'one.ts imports @gloups/contracts',
    ]);
  });
});
