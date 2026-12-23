import * as NodeServices from '@effect/platform-node/NodeServices';
import { expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Path from 'effect/Path';
import * as Str from 'effect/String';
import { build } from 'vite';

/** What draws, or belongs to one side only. `hotOn` is what Effect UI's shared part takes from the HTML one. */
const SCREENS = /\/ui\/html\/(?!internal\/hotOn\.)|\/node_modules\/(@effect\/ui-native|react)|gloups-(server|ai|mobile|web)\//u;

/** Every module an app takes in with this package, and what it leaves to the phone to find. */
const reached = Effect.fnUntraced(function* (entries: string[]) {
  const inside: string[] = [];
  const outside: string[] = [];
  yield* Effect.promise(() =>
    build({
      configFile: false,
      logLevel: 'silent',
      build: { write: false, minify: false, rollupOptions: { input: entries, preserveEntrySignatures: 'strict' } },
      plugins: [
        {
          name: 'reached',
          enforce: 'pre',
          moduleParsed: ({ id }) => void inside.push(id),
          resolveId: (id) => {
            if (/^node:|^react/u.test(id)) outside.push(id);
            return null;
          },
        },
      ],
    }),
  );
  return { inside, outside };
});

it.live(
  'runs in any app: no screen library but the shared part, and nothing of Node',
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = path.join(import.meta.dirname, '../src');
      const files = yield* fs.readDirectory(root);
      const { inside, outside } = yield* reached(Arr.map(files, (file) => path.join(root, file)));

      // The search did follow the packages.
      expect(Arr.some(inside, Str.includes('/effect/dist/ui/Query'))).toBe(true);
      const wrong = Arr.filter(inside, (id) => SCREENS.test(id));
      expect(wrong).toEqual([]);
      expect(outside).toEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
);
