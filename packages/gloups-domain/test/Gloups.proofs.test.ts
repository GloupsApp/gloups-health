import * as NodeServices from '@effect/platform-node/NodeServices';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Path from 'effect/Path';
import * as Rec from 'effect/Record';
import * as Str from 'effect/String';

import { Gloups } from '../src/Gloups.model.ts';

/** The text of each file of this folder that proves or searches, by its name. */
type Texts = Readonly<Record<string, string>>;

const texts = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const files = yield* fs.readDirectory(import.meta.dirname);
  const read = yield* Effect.forEach(
    Arr.filter(files, (file) => /\.(prove\.test|verify\.test|proofs)\.ts$/.test(file)),
    (file) => Effect.map(fs.readFileString(path.join(import.meta.dirname, file)), (text) => [file, text] as const),
    { concurrency: 'unbounded' },
  );
  return Rec.fromEntries(read);
}).pipe(Effect.provide(NodeServices.layer));

const imports = (text: string) =>
  Arr.map(Arr.fromIterable(Str.matchAll(text, /^import \{([^}]+)\} from '([^']+)'/gm)), ([, names = '', from = '']) => ({
    names: Arr.map(Str.split(names, ','), Str.trim),
    from,
  }));

/** What this text imports from the files of one kind. */
const importedFrom = (text: string, kind: 'aggregate' | 'decision') =>
  Arr.flatMap(imports(text), ({ from, names }) => (Str.endsWith(`.${kind}.ts`)(from) ? names : []));

/** The files that import this helper. */
const thatUse = (all: Texts, helper: string) =>
  Arr.filter(Rec.values(all), (text) => Arr.some(imports(text), ({ names }) => Arr.contains(names, helper)));

/**
 * What is neither proved nor searched. A proof imports an aggregate only to
 * give it to the prover, where a search imports many only to read them, so
 * those of a search count for nothing. The linter refuses an import that is not
 * used, so a proof taken out of its file is missed too.
 */
function missing(all: Texts): string[] {
  const proofs = Arr.flatMap(thatUse(all, 'brokenRules'), (text) => [
    text,
    // What `Day.prove.test.ts` proves is listed in a file of its own.
    ...Arr.flatMap(imports(text), ({ from }) =>
      Str.endsWith('.proofs.ts')(from) ? [all[Str.slice(2)(from)] ?? ''] : [],
    ),
  ]);
  const judges = [...thatUse(all, 'brokenByDecision'), ...thatUse(all, 'keepsTheRules')];
  const held = new Set([
    ...Arr.flatMap(proofs, (text) => importedFrom(text, 'aggregate')),
    ...Arr.flatMap(judges, (text) => importedFrom(text, 'decision')),
  ]);
  return Arr.filter(
    Arr.map([...Gloups.aggregates, ...Gloups.decisions], ({ name }) => name),
    (name) => !held.has(name),
  );
}

describe('every aggregate and every decision', () => {
  it.effect('is proved, or searched for a rule it breaks', () =>
    Effect.map(texts, (all) => expect(missing(all)).toEqual([])),
  );

  it.effect.each([
    ['Account.prove.test.ts', ['Account']],
    ['Body.prove.test.ts', ['Body']],
    ['Coach.prove.test.ts', ['CoachTurn', 'CoachThread', 'AskingCoach', 'ReservingCoachAnalysis', 'SettingLever']],
    ['Day.prove.test.ts', ['Day']],
    ['Day.proofs.ts', ['Day']],
    ['Day.decisions.verify.test.ts', ['AskingEstimate', 'EatingPlanned', 'MovingMeal']],
    ['Erasure.prove.test.ts', ['Erasure']],
    ['Gloups.decisions.verify.test.ts', ['AskingKitchen', 'StartingOver', 'KeepingCoachGesture', 'NotingPlate']],
    ['Kitchen.prove.test.ts', ['ShoppingList', 'Favorites', 'Cooking', 'KitchenRun']],
  ] as const)('is missed without %s', ([file, names]) =>
    Effect.map(texts, (all) => expect(new Set(missing(Rec.remove(all, file)))).toEqual(new Set(names))),
  );
});
