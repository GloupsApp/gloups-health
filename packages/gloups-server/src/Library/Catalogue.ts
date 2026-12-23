import * as Cloudflare from '@alchemy.run/cloudflare';
import { Catalogue, CatalogueUnavailable } from '@gloups/domain/Catalogue.external';
import { AdditiveFacts, CatalogueEntry, StoredProduct } from '@gloups/domain/rules/product';
import { Array as Arr, Effect, Option, pipe, Schema, String as Str } from 'effect';
import { HttpClient } from 'effect/http';
import { LibraryDb } from './LibraryDb.ts';
import { OfflineCatalogue } from './OfflineCatalogue.ts';
import { askingOpenFoodFacts, fetchAdditives, fetchBetter, fetchProduct } from './OpenFoodFacts.ts';

/** More than anyone reads: the rules group these and keep the best. */
const FOUND_MAX = 300;

const EntryRow = Schema.Struct({ ...CatalogueEntry.fields, organic: Schema.BooleanFromBit });
const readEntries = Schema.decodeUnknownEffect(Schema.Array(EntryRow));
const ENTRY = `barcode, name, brand, kcal, protein, carb, fat, fiber, sugars, "satFat", salt, grade, nova,
  additives, allergens, organic, "servingG", "packageG", "imageUrl", "canonicalId", scans`;

const Stored = Schema.fromJsonString(StoredProduct);
const readStored = Schema.decodeUnknownOption(Stored);
const writeStored = Schema.encodeEffect(Stored);

const readFacts = Schema.decodeUnknownOption(Schema.fromJsonString(AdditiveFacts));
const writeFacts = Schema.encodeEffect(Schema.fromJsonString(Schema.Array(AdditiveFacts)));
const writeCodes = Schema.encodeEffect(Schema.fromJsonString(Schema.Array(Schema.String)));

/** The search index holds every three letters in a row: fewer have none of their own. */
const INDEXED_FROM = 3;

/** One phrase: everything typed is looked for as it is, quotes and stars included. */
const phrase = (text: string) => `"${Str.replaceAll(text, '"', '""')}"`;

/** What starts with this text. LIKE ignores the case of plain letters only, so accented ones are asked both ways. */
const startingWith = (text: string) => {
  const plain = Str.replaceAll(text, /[\\%_]/g, '\\$&');
  return [`${Str.toLowerCase(plain)}%`, `${Str.toUpperCase(plain)}%`] as const;
};

/** Why it failed is already counted where the call is made; past here it is one thing. */
const unavailable = Effect.mapError(() => CatalogueUnavailable.make({}));

/** What is kept in our database, and the outside source for the rest. */
export const CatalogueLive = Catalogue.toLayer(
  Effect.gen(function* () {
    const db = yield* Cloudflare.D1.QueryDatabase(LibraryDb);
    const offline = yield* OfflineCatalogue;
    const http = yield* HttpClient.HttpClient;
    const source = askingOpenFoodFacts(http);

    const entries = (query: Cloudflare.D1.PreparedStatement) =>
      query.all().pipe(
        Effect.flatMap(({ results }) => readEntries(results)),
        Effect.orDie,
      );

    const knownAdditives = Effect.fnUntraced(function* (codes: readonly string[]) {
      const asked = yield* writeCodes(codes).pipe(Effect.orDie);
      const { results } = yield* db
        .prepare('SELECT facts FROM additive WHERE code IN (SELECT value FROM json_each(?))')
        .bind(asked)
        .all<{ readonly facts: string }>();
      return Arr.getSomes(Arr.map(results, ({ facts }) => readFacts(facts)));
    });

    const keepAdditives = Effect.fnUntraced(function* (facts: readonly AdditiveFacts[]) {
      const kept = yield* writeFacts(facts).pipe(Effect.orDie);
      yield* db
        .prepare(
          `INSERT INTO additive (code, facts) SELECT value ->> 'code', value FROM json_each(?) WHERE true
           ON CONFLICT (code) DO UPDATE SET facts = excluded.facts`,
        )
        .bind(kept)
        .run();
    });

    return {
      product: ({ barcode }) =>
        db
          .prepare('SELECT stored FROM product WHERE barcode = ?')
          .bind(barcode)
          .first<string>('stored')
          .pipe(Effect.map((stored) => Option.getOrNull(readStored(stored)))),

      fetchProduct: ({ barcode }) => fetchProduct(source, barcode).pipe(unavailable),

      saveProduct: Effect.fnUntraced(function* (product) {
        const stored = yield* writeStored(product).pipe(Effect.orDie);
        yield* db
          .prepare(
            `INSERT INTO product (barcode, stored) VALUES (?, ?)
             ON CONFLICT (barcode) DO UPDATE SET stored = excluded.stored`,
          )
          .bind(product.product.barcode, stored)
          .run();
      }),

      entry: ({ barcode }) =>
        entries(db.prepare(`SELECT ${ENTRY} FROM entry WHERE barcode = ?`).bind(barcode)).pipe(
          Effect.map((found) => found[0] ?? null),
        ),

      search: Effect.fnUntraced(function* ({ text }) {
        // SQLite reads a text no further than a zero character.
        const typed = pipe(text, Str.replaceAll('\0', ''), Str.normalize('NFC'), Str.trim);
        const letters = Arr.fromIterable(typed).length;
        if (letters === 0) return [];
        // A row without calories cannot fill a meal.
        return yield* letters < INDEXED_FROM
          ? entries(
              db
                .prepare(
                  `SELECT ${ENTRY} FROM entry
                   WHERE (name LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\') AND kcal > 0 LIMIT ${FOUND_MAX}`,
                )
                .bind(...startingWith(typed)),
            )
          : entries(
              db
                .prepare(
                  // Joined in this order, it stops at the limit instead of listing every match first.
                  `SELECT ${ENTRY} FROM (SELECT rowid AS found FROM entry_search WHERE entry_search MATCH ?)
                   CROSS JOIN entry ON id = found WHERE kcal > 0 LIMIT ${FOUND_MAX}`,
                )
                .bind(phrase(typed)),
            );
      }),

      alternatives: ({ categories, grade }) => fetchBetter(source, categories, grade).pipe(unavailable),

      additives: Effect.fnUntraced(function* ({ codes }) {
        if (codes.length === 0) return { known: [], unread: [] };
        const known = yield* knownAdditives(codes);
        const missing = Arr.dedupe(Arr.filter(codes, (code) => !Arr.some(known, (facts) => facts.code === code)));
        if (missing.length === 0) return { known, unread: [] };

        // A product without the verdicts is still a product, and the next lookup asks again.
        const fetched = yield* Effect.option(fetchAdditives(source, missing));
        if (Option.isNone(fetched)) return { known, unread: missing };
        yield* keepAdditives(fetched.value);
        return { known: Arr.appendAll(known, fetched.value), unread: [] };
      }),

      manifest: ({ country }) => offline.manifest(country),
    };
  }),
);
