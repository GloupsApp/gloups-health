// Catalogues as the server builds them, for the tests and for a phone.
import { DatabaseSync } from "node:sqlite";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Struct from "effect/Struct";

import type { Row } from "../../src/catalogue/services/offline-rows.ts";

/** The script that builds the catalogues: the tests use its SQL, so the two never part. */
const BUILD = new URL(
  "../../../gloups-server/scripts/catalogue/build.ts",
  import.meta.url
).pathname;

const sqlOf = (script: string, name: string): string => {
  const found = new RegExp(`const ${name} = \`([^\`]+)\``, "u").exec(script);

  if (found?.[1] === undefined) {
    throw new Error(`The build has no ${name}`);
  }

  return found[1];
};

export const ham: Row = {
  additives: "e250,e301,e999",
  allergens: null,
  barcode: "3017620422003",
  brand: "Synthetic Farm",
  carb: 1,
  fat: 3,
  fiber: null,
  grade: "d",
  image: "https://images.example.test/ham.200.jpg",
  kcal: 110,
  name: "Jambon cuit",
  nova: 4,
  organic: 0,
  package: 400,
  protein: 20,
  salt: 1.8,
  satfat: 1,
  serving: 40,
  sugars: 1,
};

export const spread: Row = {
  ...ham,
  additives: null,
  barcode: "3017620422010",
  grade: "e",
  kcal: 540,
  name: "Pâte à tartiner",
};

export interface Shelf {
  readonly rows: readonly Row[];
  /** The files of before the index, or before the verdicts, had neither. */
  readonly indexed?: boolean;
  readonly judged?: boolean;
}

/** Writes a catalogue as the server builds it. */
export const buildCatalogue = Effect.fnUntraced(function* (
  path: string,
  { indexed = true, judged = true, rows }: Shelf
) {
  const files = yield* FileSystem.FileSystem;
  const script = yield* files.readFileString(BUILD);
  const database = new DatabaseSync(path);
  database.exec(sqlOf(script, "SCHEMA"));
  const columns = Struct.keys(ham);
  const insert = database.prepare(
    `insert into products (${Arr.join(columns, ", ")})
     values (${Arr.join(
       Arr.map(columns, (column) => `:${column}`),
       ", "
     )})`
  );

  database.exec("begin");

  for (const row of rows) {
    insert.run({ ...row, image: row.image ?? null });
  }

  database.exec("commit");

  if (judged) {
    database.exec(`insert into additives values
      ('e250', 'Sodium nitrite', 'high', null, 'https://efsa.example.test/e250'),
      ('e301', 'Sodium ascorbate', 'none', null, null),
      ('e471', 'Synthetic', 'a word from the future', null, null)`);
  } else {
    database.exec("drop table additives");
  }

  if (indexed) {
    database.exec(sqlOf(script, "SEARCH_INDEX"));
  }

  database.close();
});
