import { ResponseType } from "@effect/ui-native/NativeHttpClient";
import { EdgeApi } from "@gloups/contracts";
import {
  OfflineCountry,
  type OfflineManifest,
} from "@gloups/domain/Catalogue.external";
import type { AdditiveFacts, ProductView } from "@gloups/domain/rules/product";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as HttpApiClient from "effect/http-api/HttpApiClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as Layer from "effect/Layer";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as RcRef from "effect/RcRef";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import { type DownloadProgress, Files } from "#native/services/Files";
import { Locales } from "#native/services/Locales";
import type { NativeError } from "#native/services/Module";
import { type Database, Sqlite } from "#native/services/Sqlite";

import {
  BY_BARCODE,
  BY_NAME,
  BY_WORDS,
  Changes,
  COUNT_ROWS,
  DELETE_ROW,
  HAS_INDEX,
  INSERT_ROW,
  patternOf,
  productOf,
  type Row,
  rowsOf,
  valuesOf,
  VERDICTS,
  verdictsOf,
  wordsOf,
} from "./offline-rows.ts";

// The names and the files of the older builds, so that nobody downloads their
// catalogue again. Signing out keeps these keys: a catalogue is nobody's.
const VERSION_KEY = "gloups.catalog.version";
const PRODUCTS_KEY = "gloups.catalog.products";
const COUNTRY_KEY = "gloups.catalog.country";

const databaseOf = (country: OfflineCountry) => `catalog-${country}.db`;
/** Beside the catalogue it replaces, so putting it in place is one move. */
const PARTIAL = "catalog.part";

const FOUND_AT_MOST = 20;

/** The catalogue on this phone. */
const Held = Schema.Struct({
  country: OfflineCountry,
  /** The moment it was built, as the manifest says it. */
  version: Schema.String,
  products: Schema.Finite,
});
type Held = typeof Held.Type;

export const CatalogueState = Schema.Struct({
  held: Schema.NullOr(Held),
  /** The catalogue to offer first. */
  suggested: OfflineCountry,
  /** Null when none is on its way. The percent is null while nobody can tell. */
  arriving: Schema.NullOr(
    Schema.Struct({ percent: Schema.NullOr(Schema.Finite) })
  ),
  /** The last one asked for did not arrive. */
  failed: Schema.Boolean,
});
export type CatalogueState = typeof CatalogueState.Type;

/** What arrived is not a catalogue, or not the one that was asked for. */
class CatalogueUnfit extends Schema.TaggedError<
  CatalogueUnfit,
  { readonly brand: unique symbol }
>()("CatalogueUnfit", {}) {}

/** The file in use, with what is asked of it only once. */
interface Opened {
  readonly database: Database;
  readonly indexed: boolean;
  readonly verdicts: readonly AdditiveFacts[] | null;
}

/**
 * The whole percent that has arrived. The file travels gzipped, so the phone
 * cannot say how large it will be once written: its build does.
 */
const percentOf =
  (plainBytes: number | undefined) =>
  ({ bytes, total }: DownloadProgress): number | null => {
    const expected = total ?? plainBytes ?? 0;

    return expected > 0
      ? Math.min(100, Math.floor((bytes / expected) * 100))
      : null;
  };

/**
 * The products of one country, kept on the phone to answer barcodes and
 * searches with no network. A phone holds one country at a time.
 */
export class OfflineCatalogue extends Context.Service<
  OfflineCatalogue,
  {
    /** What it holds and what is on its way, now and after each change. */
    readonly state: Stream.Stream<CatalogueState>;
    /**
     * Brings the catalogue of this manifest in place of the one held, or only
     * what changed since. It goes on whatever becomes of the page that asked,
     * and one comes at a time.
     */
    readonly fetch: (manifest: OfflineManifest) => Effect.Effect<void>;
    readonly remove: Effect.Effect<void>;
    /** Null when the phone does not hold it. */
    readonly lookup: (barcode: string) => Effect.Effect<ProductView | null>;
    /** The products whose name has every word, the shortest name first. */
    readonly search: (text: string) => Effect.Effect<readonly ProductView[]>;
  }
>()("@gloups/mobile/catalogue/services/OfflineCatalogue") {
  static readonly layer = ({
    baseUrl,
    token,
  }: {
    /** The API's address, such as `https://api.gloups.app`. */
    readonly baseUrl: string;
    /** Read at each download. */
    readonly token: Effect.Effect<Redacted.Redacted | null>;
  }) =>
    Layer.effect(
      this,
      Effect.gen(function* () {
        const files = yield* Files;
        const locales = yield* Locales;
        const sqlite = yield* Sqlite;
        const store = yield* KeyValueStore.KeyValueStore;
        const scope = yield* Effect.scope;
        const address = HttpApiClient.urlBuilder(EdgeApi, { baseUrl });
        const bearer = Effect.map(token, (session) =>
          session === null ? "" : `Bearer ${Redacted.value(session)}`
        );
        const edge = yield* HttpApiClient.make(EdgeApi, {
          baseUrl,
          transformClient: HttpClient.mapRequestEffect((request) =>
            Effect.map(bearer, (authorization) =>
              HttpClientRequest.setHeader(
                request,
                "authorization",
                authorization
              )
            )
          ),
        });

        const stored = Effect.gen(function* () {
          const version = yield* store.get(VERSION_KEY);

          if (version === undefined) {
            return null;
          }

          const country = yield* store.get(COUNTRY_KEY);
          const products = yield* store.get(PRODUCTS_KEY);

          return {
            // There was no choice before the first of the other countries.
            country: Schema.is(OfflineCountry)(country) ? country : "fr",
            products: Option.getOrElse(Num.parse(products ?? ""), () => 0),
            version,
          } satisfies Held;
        }).pipe(Effect.orElseSucceed(() => null));

        const [phone] = yield* locales.current;
        const state = yield* SubscriptionRef.make<CatalogueState>({
          arriving: null,
          failed: false,
          held: yield* stored,
          suggested: phone?.regionCode === "US" ? "us" : "fr",
        });
        const change = (to: Partial<CatalogueState>) =>
          SubscriptionRef.update(state, (before) => ({ ...before, ...to }));
        const held = SubscriptionRef.get(state).pipe(
          Effect.map((now) => now.held)
        );

        /**
         * The version goes last: until it is written, the phone holds the build
         * it held before, and brings this one again at worst.
         */
        const hold = Effect.fnUntraced(function* (next: Held) {
          yield* store.set(PRODUCTS_KEY, String(next.products));
          yield* store.set(COUNTRY_KEY, next.country);
          yield* store.set(VERSION_KEY, next.version);
          yield* change({ held: next });
        });

        const folder = Effect.map(
          files.documents,
          (documents) => `${documents}SQLite/`
        );

        /** Held by whoever reads the file, or puts another in its place. */
        const turn = yield* Semaphore.make(1);
        const opened = yield* RcRef.make({
          acquire: Effect.gen(function* () {
            const now = yield* held;

            if (now === null) {
              return yield* Effect.fail("none held" as const);
            }

            const database = yield* sqlite.open(databaseOf(now.country));
            const index = yield* database.all(HAS_INDEX);
            const verdicts = yield* database.all(VERDICTS).pipe(
              Effect.map(verdictsOf),
              // No such table: the file is older than them.
              Effect.orElseSucceed(() => null)
            );

            return {
              database,
              indexed: Arr.isReadonlyArrayNonEmpty(index),
              verdicts,
            } satisfies Opened;
          }),
          idleTimeToLive: "Infinity",
        });

        /** What the file says. A file that cannot be read says nothing. */
        const reading = (
          ask: (file: Opened) => Effect.Effect<readonly Row[], NativeError>
        ): Effect.Effect<readonly ProductView[]> =>
          RcRef.get(opened).pipe(
            Effect.flatMap((file) =>
              Effect.map(ask(file), Arr.map(productOf(file.verdicts)))
            ),
            Effect.scoped,
            (work) => turn.withPermit(work),
            Effect.orElseSucceed(() => [])
          );

        const removeFile = (country: OfflineCountry) =>
          Effect.flatMap(folder, (at) =>
            files.remove(`${at}${databaseOf(country)}`)
          );

        /** A page that says yes to anything, as a hotel's network does, is no catalogue. */
        const inspect = sqlite.open(PARTIAL).pipe(
          Effect.flatMap((file) =>
            file.all("select barcode from products limit 1")
          ),
          Effect.filterOrFail(Arr.isReadonlyArrayNonEmpty, () =>
            CatalogueUnfit.make()
          ),
          Effect.scoped
        );

        /**
         * Puts the new file in place only once it is whole: half a catalogue
         * that answers wrong is worse than none.
         */
        const fetchWhole = Effect.fnUntraced(function* ({
          country,
          plainBytes,
          products,
          version,
        }: OfflineManifest) {
          const at = yield* folder;
          const partial = `${at}${PARTIAL}`;
          const authorization = yield* bearer;
          yield* files.makeDirectory(at);
          yield* files
            .download({
              headers: { authorization },
              to: partial,
              url: address.catalogue.file({ query: { country } }),
            })
            .pipe(
              Stream.map(percentOf(plainBytes)),
              // A picture for each percent, and not for each piece that arrives.
              Stream.changes,
              Stream.runForEach((percent) => change({ arriving: { percent } }))
            );

          yield* inspect.pipe(
            Effect.andThen(
              Effect.gen(function* () {
                const before = yield* held;
                yield* RcRef.invalidate(opened);
                yield* files.move(partial, `${at}${databaseOf(country)}`);
                yield* hold({ country, products, version });

                if (before !== null && before.country !== country) {
                  yield* Effect.ignore(removeFile(before.country));
                }
              }).pipe(Effect.uninterruptible, (swap) => turn.withPermit(swap))
            ),
            Effect.onError(() => Effect.ignore(files.remove(partial)))
          );
        });

        /**
         * Writes what changed since the build this phone holds: a few hundred
         * kilobytes a month, where the whole file is tens of megabytes.
         */
        const fetchChanges = Effect.fnUntraced(function* ({
          country,
          delta,
          products,
          version,
        }: OfflineManifest) {
          const now = yield* held;

          if (now?.country !== country || now.version !== delta?.from) {
            return yield* CatalogueUnfit.make();
          }

          const json = yield* edge.catalogue
            .changes({ query: { country } })
            .pipe(
              Effect.flatMap((body) =>
                body.pipe(Stream.decodeText(), Stream.mkString)
              ),
              // By default a phone hands over text, in a charset it guesses.
              Effect.provideService(ResponseType, "binary")
            );
          const { deleted, from, to, upserts } =
            yield* Schema.decodeEffect(Changes)(json);

          if (from !== now.version || to !== version) {
            return yield* CatalogueUnfit.make();
          }

          yield* RcRef.get(opened).pipe(
            Effect.flatMap(({ database }) =>
              database.transaction((own) =>
                Effect.gen(function* () {
                  const gone = [
                    ...Arr.map(upserts, ({ barcode }) => barcode),
                    ...deleted,
                  ];
                  yield* own.runEach(
                    DELETE_ROW,
                    Arr.map(gone, (barcode) => [barcode])
                  );
                  yield* own.runEach(INSERT_ROW, Arr.map(upserts, valuesOf));
                  yield* own.run(COUNT_ROWS, String(products));
                })
              )
            ),
            Effect.scoped,
            // A reader would find the file locked.
            (work) => turn.withPermit(work)
          );
          yield* hold({ country, products, version });
        });

        const bring = (manifest: OfflineManifest) =>
          fetchChanges(manifest).pipe(
            Effect.catch(() => fetchWhole(manifest)),
            Effect.exit,
            Effect.flatMap((exit) =>
              change({ arriving: null, failed: Exit.isFailure(exit) })
            )
          );

        return OfflineCatalogue.of({
          fetch: (manifest) =>
            SubscriptionRef.modify(state, (now) =>
              now.arriving === null
                ? [true, { ...now, arriving: { percent: null }, failed: false }]
                : [false, now]
            ).pipe(
              Effect.flatMap((begins) =>
                begins
                  ? bring(manifest).pipe(Effect.forkIn(scope), Effect.asVoid)
                  : Effect.void
              ),
              Effect.uninterruptible
            ),
          lookup: (barcode) =>
            Effect.map(
              reading(({ database }) =>
                Effect.map(database.all(BY_BARCODE, barcode), rowsOf)
              ),
              ([product]) => product ?? null
            ),
          remove: Effect.gen(function* () {
            yield* RcRef.invalidate(opened);
            // Every one, so nothing that a change of country left outlives this.
            yield* Effect.forEach(
              OfflineCountry.literals,
              (country) => Effect.ignore(removeFile(country)),
              { concurrency: 1, discard: true }
            );
            yield* Effect.forEach(
              [VERSION_KEY, PRODUCTS_KEY, COUNTRY_KEY],
              (key) => Effect.ignore(store.remove(key)),
              { concurrency: 1, discard: true }
            );
            yield* change({ failed: false, held: null });
          }).pipe(Effect.uninterruptible, (work) => turn.withPermit(work)),
          search: (text) =>
            reading(({ database, indexed }) => {
              const words = wordsOf(text);

              if (indexed && Option.isNone(words)) {
                return Effect.succeed([]);
              }

              return Effect.map(
                indexed && Option.isSome(words)
                  ? database.all(BY_WORDS, words.value, FOUND_AT_MOST)
                  : database.all(BY_NAME, patternOf(text), FOUND_AT_MOST),
                rowsOf
              );
            }),
          state: SubscriptionRef.changes(state),
        });
      })
    );
}
