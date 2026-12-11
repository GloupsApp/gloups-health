/**
 * Boils the ANSES Ciqual table down to what an estimate needs: its French and
 * English names and six figures per hundred grams. The source is the XML export, kept out of the
 * repository; the result goes in, small enough to read at startup.
 *
 *   bun run --filter @gloups/server build:ciqual data/ciqual-src
 */
import { BunServices } from '@effect/platform-bun';
import { Array as Arr, Console, Effect, FileSystem, Path, pipe, String as Str } from 'effect';
import { toJson } from '../src/shared/domain/json';

/**
 * Constituent codes in the Ciqual export. Energy comes in two flavours and a
 * third of the foods carry only the second: the regulation figure first, the
 * Jones one when that is all there is.
 */
const KCAL = 328;
const KCAL_JONES = 333;
const PROTEIN = 25000;
const CARB = 31000;
const FAT = 40000;
const FIBER = 34100;
const ALCOHOL = 60000;

interface Row {
  code: number;
  name: string;
  nameEn: string;
  kcal: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  fiberG: number;
  alcoholG: number;
}

function text(block: string, tag: string): string {
  const match = new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(block);
  return match === null ? '' : Str.trim(match[1]);
}

/** "< 0,5" and "traces" both mean nothing worth counting. */
function figure(raw: string): number {
  const cleaned = pipe(raw, Str.replace(',', '.'), Str.replace(/[<>]/g, ''), Str.trim);
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : 0;
}

const main = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dir = path.resolve(process.argv[2] ?? 'data/ciqual-src');
  const decode = (file: string) =>
    fs.readFile(path.resolve(dir, file)).pipe(Effect.map((bytes) => new TextDecoder('windows-1252').decode(bytes)));

  const foods = yield* decode('alim_2020_07_07.xml');
  const names = new Map<number, { fr: string; en: string }>();
  for (const block of Str.split(foods, '<ALIM>').slice(1)) {
    names.set(Number(text(block, 'alim_code')), {
      fr: text(block, 'alim_nom_fr'),
      en: text(block, 'alim_nom_eng'),
    });
  }

  const compositions = yield* decode('compo_2020_07_07.xml');
  const rows = new Map<number, Row>();
  for (const block of Str.split(compositions, '<COMPO>').slice(1)) {
    const code = Number(text(block, 'alim_code'));
    const constituent = Number(text(block, 'const_code'));
    const value = figure(text(block, 'teneur'));

    const row = rows.get(code) ?? {
      code,
      name: names.get(code)?.fr ?? '',
      nameEn: names.get(code)?.en ?? '',
      kcal: 0,
      proteinG: 0,
      carbG: 0,
      fatG: 0,
      fiberG: 0,
      alcoholG: 0,
    };
    if (constituent === KCAL) row.kcal = Math.round(value);
    else if (constituent === KCAL_JONES && row.kcal === 0) row.kcal = Math.round(value);
    else if (constituent === PROTEIN) row.proteinG = value;
    else if (constituent === CARB) row.carbG = value;
    else if (constituent === FAT) row.fatG = value;
    else if (constituent === FIBER) row.fiberG = value;
    else if (constituent === ALCOHOL) row.alcoholG = value;
    else continue;
    rows.set(code, row);
  }

  // A third of the foods carry no energy figure at all, honey among them, while
  // their macros are there. The regulation's own factors fill the gap, and a
  // food with nothing to add up is left out: the model's guess beats a
  // confident zero.
  for (const row of rows.values()) {
    if (row.kcal === 0) {
      row.kcal = Math.round(
        4 * row.proteinG + 4 * row.carbG + 9 * row.fatG + 7 * row.alcoholG + 2 * row.fiberG,
      );
    }
  }
  const table = Arr.filter([...rows.values()], (row) => row.name !== '' && row.kcal > 0).sort(
    (a, b) => a.code - b.code,
  );
  const written = yield* toJson(table);
  yield* fs.writeFileString(path.resolve('data/ciqual.json'), written);
  yield* Console.log(`${table.length} aliments écrits dans data/ciqual.json`);
});

await main.pipe(Effect.provide(BunServices.layer), Effect.runPromise);
