import * as NodeServices from '@effect/platform-node/NodeServices';
import { expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Path from 'effect/Path';
import * as Str from 'effect/String';

import { Gloups } from '../src/Gloups.model.ts';

/** What the proofs and the searches import. The linter refuses an import that is not used. */
const imported = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const files = yield* fs.readDirectory(import.meta.dirname);
  const proofs = Arr.filter(files, (file) => /\.(prove\.test|decisions\.verify\.test|proofs)\.ts$/.test(file));
  const texts = yield* Effect.forEach(proofs, (file) => fs.readFileString(path.join(import.meta.dirname, file)), {
    concurrency: 'unbounded',
  });
  return new Set(
    Arr.flatMap(texts, (text) =>
      Arr.flatMap(Arr.fromIterable(Str.matchAll(text, /^import \{([^}]+)\} from '\.\.\/src/gm)), ([, names = '']) =>
        Arr.map(Str.split(names, ','), Str.trim),
      ),
    ),
  );
}).pipe(Effect.provide(NodeServices.layer));

it.effect('every aggregate and every decision is proved, or searched for a rule it breaks', () =>
  Effect.gen(function* () {
    const names = yield* imported;
    const { aggregates, decisions } = Gloups;
    const classes = Arr.map([...aggregates, ...decisions], ({ name }) => name);
    expect(classes).toContain('AskingKitchen');
    expect(Arr.filter(classes, (name) => !names.has(name))).toEqual([]);
  }),
);
