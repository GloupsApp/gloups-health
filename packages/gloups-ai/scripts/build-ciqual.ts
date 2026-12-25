/**
 * Boils the ANSES Ciqual table down to what an estimate needs: its French and
 * English names, and six figures per hundred grams. The source is the XML
 * export of 2020, 100 MB kept out of the repository
 * (https://zenodo.org/records/4770600, XML_2020_07_07.zip). The result goes in,
 * small enough to read at startup. From this package, with the unzipped folder:
 *
 *   bun scripts/build-ciqual.ts <folder>
 */
import { BunRuntime, BunServices } from '@effect/platform-bun';
import { Array as Arr, Console, Effect, FileSystem, Option, Order, Path, pipe, Schema, String as Str } from 'effect';
import { Argument, Command } from 'effect/cli';

import type { TableFood } from '../src/meals/food-table.ts';

const FOODS = 'alim_2020_07_07.xml';
const COMPOSITIONS = 'compo_2020_07_07.xml';

/** What the export calls each figure. */
const FIGURES = {
  proteinG: '25000',
  carbG: '31000',
  fatG: '40000',
  fiberG: '34100',
  alcoholG: '60000',
} as const;
/**
 * Energy comes in two flavours, and a third of the foods carry only the second:
 * the regulation's figure first, the Jones one when that is all there is.
 */
const KCAL = '328';
const KCAL_JONES = '333';

const textOf = (...[block, tag]: [block: string, tag: string]): string =>
  Str.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))(block).pipe(
    Option.map(([, text = '']) => Str.trim(text)),
    Option.getOrElse(() => ''),
  );

/** "&lt; 0,5", "traces" and "-" all mean nothing worth counting. */
function figureOf(raw: string): number {
  const value = pipe(raw, Str.replace(',', '.'), Number);
  return Number.isFinite(value) ? value : 0;
}

const blocks = (...[xml, tag]: [xml: string, tag: string]): readonly string[] =>
  Arr.drop(Str.split(xml, `<${tag}>`), 1);

/** The foods whose name and energy are known, by code. */
export function ciqualTable(source: { readonly foods: string; readonly compositions: string }): readonly TableFood[] {
  const contents = new Map<string, Map<string, number>>();
  for (const block of blocks(source.compositions, 'COMPO')) {
    const code = textOf(block, 'alim_code');
    const figures = contents.get(code) ?? new Map<string, number>();
    figures.set(textOf(block, 'const_code'), figureOf(textOf(block, 'teneur')));
    contents.set(code, figures);
  }

  const table = Arr.map(blocks(source.foods, 'ALIM'), (block): TableFood => {
    const code = textOf(block, 'alim_code');
    const per100 = (constituent: string) => contents.get(code)?.get(constituent) ?? 0;
    const figures = {
      proteinG: per100(FIGURES.proteinG),
      carbG: per100(FIGURES.carbG),
      fatG: per100(FIGURES.fatG),
      fiberG: per100(FIGURES.fiberG),
      alcoholG: per100(FIGURES.alcoholG),
    };
    const { alcoholG, carbG, fatG, fiberG, proteinG } = figures;
    return {
      code: Number(code),
      name: textOf(block, 'alim_nom_fr'),
      nameEn: textOf(block, 'alim_nom_eng'),
      // Some foods carry no energy at all, honey among them, while their macros
      // are there. The regulation's own factors fill the gap.
      kcal:
        Math.round(per100(KCAL)) ||
        Math.round(per100(KCAL_JONES)) ||
        Math.round(4 * proteinG + 4 * carbG + 9 * fatG + 7 * alcoholG + 2 * fiberG),
      ...figures,
    };
  });
  return pipe(
    table,
    // With nothing to add up, the model's guess beats a confident zero.
    Arr.filter(({ kcal, name }) => name !== '' && kcal > 0),
    Arr.sort(Order.mapInput(Order.Number, ({ code }: TableFood) => code)),
  );
}

const command = Command.make(
  'build-ciqual',
  { folder: Argument.Directory('folder', { mustExist: true }).pipe(Argument.withDescription('The XML export, unzipped')) },
  Effect.fnUntraced(function* ({ folder }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const read = (file: string) =>
      fs.readFile(path.join(folder, file)).pipe(Effect.map((bytes) => new TextDecoder('windows-1252').decode(bytes)));

    const [foods, compositions] = yield* Effect.all([read(FOODS), read(COMPOSITIONS)], { concurrency: 1 });
    const table = ciqualTable({ foods, compositions });
    const target = path.join(import.meta.dir, '../data/ciqual.json');
    const written = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(table);
    yield* fs.writeFileString(target, written);
    yield* Console.log(`${table.length} foods in ${target}`);
  }),
).pipe(Command.withDescription('Builds the food table the estimates read their figures from.'));

if (import.meta.main) {
  Command.run(command, { version: '1.0.0' }).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain);
}
