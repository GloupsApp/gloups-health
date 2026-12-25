// What the catalogue's file holds, and what the app makes of it. The build of
// the file is `packages/gloups-server/scripts/catalogue/build.ts`.
import { assessNutrients } from "@gloups/domain/rules/nutrient-levels";
import {
  AdditiveFacts,
  fromEntry,
  named,
  orderFacts,
  type ProductView,
  rateProduct,
} from "@gloups/domain/rules/product";
import { AdditiveRisk } from "@gloups/domain/rules/product-score";
import * as Arr from "effect/Array";
import { flow } from "effect/Function";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as Struct from "effect/Struct";

const text = Schema.NullOr(Schema.String);
const figure = Schema.NullOr(Schema.Finite);

/** A product, by the names of its columns: in the file, and in a list of changes. */
export const Row = Schema.Struct({
  barcode: Schema.String,
  name: Schema.String,
  brand: text,
  kcal: Schema.Finite,
  protein: figure,
  carb: figure,
  fat: figure,
  fiber: figure,
  sugars: figure,
  satfat: figure,
  salt: figure,
  grade: text,
  nova: figure,
  additives: text,
  allergens: text,
  organic: Schema.Finite,
  serving: figure,
  package: figure,
  /** Missing from a list of changes that does not follow the pictures. */
  image: Schema.optionalKey(text),
});
export type Row = typeof Row.Type;

const COLUMNS = Struct.keys(Row.fields);

const selected = Arr.join(
  Arr.map(COLUMNS, (column) => `p.${column}`),
  ", "
);

export const BY_BARCODE = `select ${selected} from products p where p.barcode = ?`;

/** The index folds accents and has one entry for each word. */
export const BY_WORDS = `select ${selected} from products_fts f join products p on p.id = f.rowid
  where products_fts match ? order by length(p.name) asc limit ?`;

/** For a file built before the index: a scan of the names. */
export const BY_NAME = `select ${selected} from products p
  where p.name like ? escape '\\' order by length(p.name) asc limit ?`;

export const HAS_INDEX =
  "select 1 as found from sqlite_master where name = 'products_fts'";

export const VERDICTS =
  'select code, name, risk, adi, source_url as "sourceUrl" from additives';

// A delete then an insert rather than a replace: the triggers that keep the
// index in step only fire on those.
export const DELETE_ROW = "delete from products where barcode = ?";
export const INSERT_ROW = `insert into products (${Arr.join(COLUMNS, ", ")})
  values (${Arr.join(
    Arr.map(COLUMNS, () => "?"),
    ", "
  )})`;
export const COUNT_ROWS =
  "insert or replace into meta (key, value) values ('products', ?)";

export const valuesOf = (row: Row) =>
  Arr.map(COLUMNS, (column) => row[column] ?? null);

/** What changed between two builds. */
export const Changes = Schema.fromJsonString(
  Schema.Struct({
    from: Schema.String,
    to: Schema.String,
    upserts: Schema.Array(Row),
    deleted: Schema.Array(Schema.String),
  })
);

/** The rows a schema can read. One it cannot must not take the others with it. */
const readable = <S extends Schema.Constraint>(
  schema: S & { readonly DecodingServices: never }
) => {
  const decode = Schema.decodeUnknownOption(schema);

  return (rows: readonly unknown[]): S["Type"][] =>
    Arr.getSomes(Arr.map(rows, (row) => decode(row)));
};

export const rowsOf = readable(Row);

const Verdict = Schema.Struct({ ...AdditiveFacts.fields, risk: Schema.String });
const isRisk = Schema.is(AdditiveRisk);

/** What the EFSA says of each additive. A risk this build does not know claims nothing. */
export const verdictsOf = flow(
  readable(Verdict),
  Arr.map((one): AdditiveFacts => ({
    ...one,
    risk: isRisk(one.risk) ? one.risk : "unknown",
  }))
);

/**
 * One prefix for each word, cut where the index cuts: it keeps no positions, so
 * it finds no phrases. A lone letter beside other words only slows it down.
 * None for a text without a letter or a figure.
 */
export const wordsOf = (query: string): Option.Option<string> => {
  const words = Arr.filter(Str.split(query, /[^\p{L}\p{N}]+/u), Str.isNonEmpty);
  const kept =
    words.length > 1 ? Arr.filter(words, (word) => word.length > 1) : words;

  return Arr.isArrayNonEmpty(kept)
    ? Option.some(
        Arr.join(
          Arr.map(kept, (word) => `"${word}"*`),
          " "
        )
      )
    : Option.none();
};

/** `%` and `_` are letters here, as typed. */
export const patternOf = (query: string): string =>
  `%${Str.replaceAll(query, /[\\%_]/gu, String.raw`\$&`)}%`;

/**
 * The product as the server would show it. `verdicts` is null for a file built
 * before they travelled with it: each additive is then unread.
 */
export const productOf =
  (verdicts: readonly AdditiveFacts[] | null) =>
  (row: Row): ProductView => {
    const product = fromEntry({
      ...row,
      canonicalId: null,
      imageUrl: row.image ?? null,
      organic: row.organic === 1,
      packageG: row.package,
      satFat: row.satfat,
      scans: null,
      servingG: row.serving,
    });
    const facts = orderFacts(
      product.additives,
      verdicts ?? [],
      new Set(verdicts === null ? product.additives : [])
    );

    return {
      ...named(rateProduct(product, facts), "fr"),
      // From the row, where a figure nobody declared is missing. On a product it
      // is 0, and a page would praise its low fat.
      nutrients: assessNutrients({
        beverage: false,
        energyKcal: row.kcal,
        fat: row.fat,
        fiber: row.fiber,
        protein: row.protein,
        salt: row.salt,
        saturatedFat: row.satfat,
        sugars: row.sugars,
      }),
    };
  };
