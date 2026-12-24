import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import type { WorkerProps } from '@alchemy.run/cloudflare/Workers';
import { WorkerBundle } from '@alchemy.run/cloudflare/Workers/Sources/Rolldown';
import { PlatformServices } from 'alchemy/Util/PlatformServices';
import { Array as Arr, Effect, FileSystem, Record as Rec, String as Str } from 'effect';
import { type Declaration, declaredBy } from '../stack.ts';

/*
 * Cloudflare refuses a Worker that takes more than a second to start, on
 * machines of its own that are slower on some days. What a start costs is
 * mostly reading code, so its size stands for it here, whatever the runner.
 */

/**
 * The most a start may read, in characters of the bundle. At 3,900,000 some
 * deploys were refused and some were not. Before raising it, load with
 * `import()` what few requests need, as `Agents/Mcp.ts` and `@gloups/ai` do.
 */
const MOST = 2_450_000;

/** The root's stack, which lives outside this package. */
const { gloups }: { readonly gloups: Declaration } = await import(
  new URL('../../../../alchemy.run.ts', import.meta.url).pathname
);

/** The Worker's files, as a deploy to `staging` sends them. The first is what Cloudflare starts. */
const built = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const directory = yield* fs.makeTempDirectory({ prefix: 'gloups-start-' });
  const { resources } = yield* declaredBy(gloups)('staging');
  // SAFETY: this is the one resource of that name, and `pins.test.ts` holds it to be a Worker.
  const props = resources['Gloups']?.Props as WorkerProps & { readonly main: string };
  const bundler = yield* WorkerBundle;
  const { files } = yield* bundler.build({
    id: 'Gloups',
    main: props.main,
    compatibility: { date: props.compatibility?.date ?? '', flags: [...(props.compatibility?.flags ?? [])] },
    entry: { kind: 'effect', exports: props.exports ?? {} },
    stack: { name: 'Gloups', stage: 'staging' },
    extraOptions: { ...props.build, output: { ...props.build?.output, dir: directory } },
  });
  const code = Arr.filter(files, ({ path }) => Str.endsWith('.js')(path));
  return { directory, flags: props.compatibility?.flags ?? [], files: Rec.fromEntries(Arr.map(code, ({ content, path }) => [path, String(content)] as const)) };
});

let directory = '';
let flags: readonly string[] = [];
let files: Readonly<Record<string, string>> = {};
beforeAll(
  () =>
    built.pipe(
      Effect.map((made) => {
        ({ directory, files, flags } = made);
      }),
      Effect.provide(PlatformServices),
      Effect.runPromise,
    ),
  120_000,
);
afterAll(() =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.remove(directory, { recursive: true })),
    Effect.provide(PlatformServices),
    Effect.runPromise,
  ),
);

const ENTRY = 'GloupsWorker.js';

/** What a file loads with it: `import ... from "./x.js"`, and not `import("./x.js")`. */
const STATIC = /(?:from|import)\s*["']\.\/([^"']+)["']/g;

/** All that is read to run a file, itself included. */
function readBy(name: string, seen: ReadonlySet<string> = new Set()): ReadonlySet<string> {
  if (seen.has(name)) return seen;
  return Arr.reduce(
    Arr.fromIterable(Str.matchAll(files[name] ?? '', STATIC)),
    new Set([...seen, name]) as ReadonlySet<string>,
    (all, [, target = '']) => readBy(target, all),
  );
}

const codeOf = (names: Iterable<string>) => Arr.join(Arr.map([...names], (name) => files[name] ?? ''), '');

const FOODS = 'Pastis (anise-flavoured spirit)';
const PLANS = 'Tu prépares les repas de la semaine';

/** What the runtime gives the bundle, as far as loading it goes. */
const HOST = `class Host {}
export { Host as DurableObject, Host as RpcTarget, Host as WorkerEntrypoint, Host as WorkflowEntrypoint };
export const env = {};`;

describe('the start of the API', () => {
  it(`reads ${MOST} characters at most`, () => {
    const read = Arr.map([...readBy(ENTRY)], (name) => [name, Str.length(files[name] ?? '')] as const);
    expect(read.length).toBeGreaterThan(1);
    expect(Arr.reduce(read, 0, (sum, [, length]) => sum + length)).toBeLessThanOrEqual(MOST);
  });

  // Neither shows in the size, yet the start would cost a third more without them.
  it('is spared the stack traces Effect takes, and the files nobody has asked for', () => {
    const spared = /^globalThis\.Object\.defineProperty\(globalThis\.Error,.stackTraceLimit.,\{get\(/;
    const without = Arr.filter([...readBy(ENTRY)], (name) => !spared.test(files[name] ?? ''));
    expect(without).toEqual([]);
    expect(flags).toContain('new_module_registry');
  });

  it('leaves the food table, the agents and the models to whoever asks for them', () => {
    const code = codeOf(readBy(ENTRY));
    const all = codeOf(Rec.keys(files));
    for (const mark of [FOODS, PLANS, 'record_weight', 'anthropic-version', '@cf/google/gemma-4']) {
      expect({ mark, shipped: Str.includes(all, mark) }).toEqual({ mark, shipped: true });
      expect({ mark, atStart: Str.includes(code, mark) }).toEqual({ mark, atStart: false });
    }
  });

  // Both are asked for in a request of the Worker's own, which has 10 ms on the free plan.
  it('reads neither the food table nor the plans for a tip, or for the macros of a product', () => {
    for (const purpose of ['tips', 'macros']) {
      const asking = Arr.filter(Rec.keys(files), (name) => new RegExp(`purpose:.${purpose}.`).test(files[name] ?? ''));
      expect({ purpose, files: asking.length }).toEqual({ purpose, files: 1 });
      const code = codeOf(Arr.flatMap(asking, (name) => [...readBy(name)]));
      const read = { foods: Str.includes(code, FOODS), plans: Str.includes(code, PLANS) };
      expect({ purpose, ...read }).toEqual({ purpose, foods: false, plans: false });
    }
  });

  // Files that need each other can be run in an order where one is not there yet.
  it('can load every file it ships', () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* fs.writeFileString(`${directory}/host.js`, HOST);
      yield* Effect.forEach(
        Rec.toEntries(files),
        ([name, code]) => fs.writeFileString(`${directory}/${name}`, Str.replaceAll('"cloudflare:workers"', '"./host.js"')(code)),
        { concurrency: 'unbounded' },
      );
      // The entry first, as Cloudflare does.
      const loads = Arr.map([ENTRY, ...Rec.keys(files)], (name) => `await import('./${name}');`);
      yield* fs.writeFileString(`${directory}/load.js`, Arr.join([...loads, 'console.log(String(Error.stackTraceLimit));'], '\n'));
      // In a process of its own: the bundle brings a second copy of all that the tests run on.
      const child = Bun.spawn([process.execPath, `${directory}/load.js`], { stdout: 'pipe', stderr: 'pipe' });
      const [out, err] = yield* Effect.promise(() =>
        Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]),
      );
      // The limit is lifted while a file loads, and put back: 10 is its default.
      expect({ err, out }).toEqual({ err: '', out: '10\n' });
    }).pipe(Effect.provide(PlatformServices), Effect.runPromise));
});
