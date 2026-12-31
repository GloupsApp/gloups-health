import * as NodeRuntime from '@effect/platform-node/NodeRuntime';
import * as NodeServices from '@effect/platform-node/NodeServices';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Layer from 'effect/Layer';
import * as Path from 'effect/Path';
import * as Rec from 'effect/Record';
import * as Schema from 'effect/Schema';

import * as kept from './Import.kept.ts';

/**
 * Writes `Import.golden.json`: the rows of `Import.kept.ts` as the server
 * before the rebuild reads them back, defaults included, the columns its tables
 * have, and what it shows and exports of those people. It writes them in an
 * empty PostgreSQL database, migrated by that server, and runs that server's
 * own code, from a checkout of 56d77f2 with its dependencies installed and
 * `bun run contracts:build` run:
 *
 *     DATABASE_URL=postgresql://… bun test/Import.capture.ts /path/to/that/checkout
 */

type Row = Readonly<Record<string, unknown>>;
type Asked = Effect.Effect<unknown, Error>;

interface OldDatabase {
  readonly insert: (table: unknown) => { readonly values: (rows: unknown) => Asked };
  readonly select: () => { readonly from: (table: unknown) => Effect.Effect<readonly Row[], Error> };
}
/** What this file asks of the old services, each by the person and what is written beside it. */
type OldService = Readonly<Record<string, (person: string, ...rest: readonly unknown[]) => Asked>>;
type OldLayer = Layer.Layer<'Old', Error, 'Old'>;
type OldKey = Context.Key<'Old', OldService> & { readonly layer: OldLayer };

const date = (at: string) => DateTime.toDateUtc(DateTime.makeUnsafe(at));
/** The columns take a `Date`; what is inside a JSON column stays text, and so does a lever's week. */
const written = (row: object): Row =>
  Rec.map({ ...row } as Row, (value) =>
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) ? date(value) : value,
  );

const capture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const checkout = process.argv[2];
  if (checkout === undefined) return yield* Effect.die('Give the path of a checkout from before the rebuild.');
  const load = <Module>(file: string) =>
    Effect.promise((): Promise<Module> => import(path.resolve(checkout, 'packages/gloups-server/src', file)));
  const old = <Name extends string>(file: string) => load<Record<Name, OldKey>>(file);
  const layerOf = <Name extends string>(file: string) => load<Record<Name, OldLayer>>(file);

  const { Database, databaseLayer } = yield* load<{
    readonly Database: Context.Key<'Old', OldDatabase>;
    readonly databaseLayer: (url: unknown) => Layer.Layer<'Old', Error>;
  }>('db/database.ts');
  // Its own reader: a secret can only be opened by the copy of Effect that closed it.
  const { databaseUrl } = yield* load<{ readonly databaseUrl: Asked }>('config.ts');
  const url = yield* databaseUrl;
  const tables = yield* load<Readonly<Record<string, object>>>('db/schema.ts');
  const { AccountExport } = yield* old<'AccountExport'>('account/application/account-export.ts');
  const { accountExportLayer } = yield* layerOf<'accountExportLayer'>('account/infrastructure/account-export.ts');
  const { Days } = yield* old<'Days'>('logging/application/days.ts');
  const { dayRecordsLayer } = yield* layerOf<'dayRecordsLayer'>('logging/infrastructure/drizzle-day-records.ts');
  const { DayNeighbours } = yield* old<'DayNeighbours'>('logging/application/day-neighbours.ts');
  const { BudgetReviews } = yield* old<'BudgetReviews'>('progress/application/budget-reviews.ts');
  const { budgetReviewsLayer } = yield* layerOf<'budgetReviewsLayer'>(
    'progress/infrastructure/drizzle-budget-reviews.ts',
  );
  const { PlannedMeals } = yield* old<'PlannedMeals'>('planning/application/planned-meals.ts');
  const { plannedMealsLayer } = yield* layerOf<'plannedMealsLayer'>('planning/infrastructure/drizzle-planned-meals.ts');
  const { ShoppingItems } = yield* old<'ShoppingItems'>('planning/application/shopping-items.ts');
  const { shoppingItemsLayer } = yield* layerOf<'shoppingItemsLayer'>(
    'planning/infrastructure/drizzle-shopping-items.ts',
  );
  const { FavoriteStore } = yield* old<'FavoriteStore'>('logging/application/favorite-store.ts');
  const { favoriteStoreLayer } = yield* layerOf<'favoriteStoreLayer'>(
    'logging/infrastructure/drizzle-favorite-store.ts',
  );
  const { CoachThreads } = yield* old<'CoachThreads'>('coaching/application/coach-ports.ts');
  const { coachThreadsLayer } = yield* layerOf<'coachThreadsLayer'>(
    'coaching/infrastructure/drizzle-coach-threads.ts',
  );

  // No review runs here: it asks for a next one at a later date, and would only write.
  const neighbours = Layer.effect(
    DayNeighbours,
    Effect.gen(function* () {
      const reviews = yield* BudgetReviews;
      const plans = yield* PlannedMeals;
      return {
        review: () => Effect.void,
        pendingAdjustment: (person: string) => reviews['pending']!(person),
        planned: (person: string, asked: unknown) => plans['list']!(person, asked, asked),
      };
    }),
  );
  const services = Layer.mergeAll(accountExportLayer, Days.layer, favoriteStoreLayer, shoppingItemsLayer, coachThreadsLayer).pipe(
    Layer.provideMerge(neighbours),
    Layer.provideMerge(Layer.mergeAll(dayRecordsLayer, budgetReviewsLayer, plannedMealsLayer)),
    Layer.provideMerge(databaseLayer(url)),
  );

  const golden = yield* Effect.gen(function* () {
    const db = yield* Database;
    yield* Effect.forEach(
      Rec.toEntries<string, readonly object[]>(kept.rows),
      ([table, rows]) =>
        // One at a time: the coach's messages are numbered as they are written.
        Effect.forEach(rows, (row) => db.insert(tables[table]).values(written(row)), { concurrency: 1, discard: true }),
      { concurrency: 1, discard: true },
    );

    const names = Arr.filter(
      Rec.keys(kept.rows),
      (table) => table !== 'account',
    );
    const readBack = yield* Effect.forEach(names, (table) =>
      Effect.map(db.select().from(tables[table]), (rows) => [table, rows] as const),
      { concurrency: 1 },
    );

    const days = yield* Days;
    const accounts = yield* AccountExport;
    const favorites = yield* FavoriteStore;
    const shopping = yield* ShoppingItems;
    const threads = yield* CoachThreads;
    const people = yield* Effect.forEach(
      [kept.ada, kept.bob],
      (person) =>
        Effect.gen(function* () {
          const shown = yield* Effect.forEach(
            kept.dates,
            (asked) => Effect.map(days['getDay']!(person, asked, date(kept.now)), (day) => [asked, day] as const),
            { concurrency: 1 },
          );
          return [
            person,
            {
              export: yield* accounts['read']!(person),
              days: Rec.fromEntries(shown),
              favorites: yield* favorites['list']!(person),
              shopping: yield* shopping['list']!(person),
              messages: yield* threads['recent']!(person),
              lever: yield* threads['lever']!(person),
            },
          ] as const;
        }),
      { concurrency: 1 },
    );
    return {
      // Every table there is, whoever takes it: `Import.test.ts` says of each column where it goes.
      columns: Rec.map(
        Rec.filter(tables, (table) => typeof table === 'object' && Symbol.for('drizzle:Columns') in table),
        (table) => Rec.keys((table as Record<symbol, Row>)[Symbol.for('drizzle:Columns')] ?? {}),
      ),
      rows: Rec.fromEntries(readBack),
      people: Rec.fromEntries(people),
    };
  }).pipe(Effect.provide(services as unknown as Layer.Layer<'Old', Error>));

  const json = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown, { space: 2 }))(golden);
  yield* fs.writeFileString(path.join(import.meta.dirname, 'Import.golden.json'), `${json}\n`);
});

NodeRuntime.runMain(capture.pipe(Effect.scoped, Effect.provide(NodeServices.layer)));
