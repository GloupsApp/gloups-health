import * as NodeRuntime from '@effect/platform-node/NodeRuntime';
import * as NodeServices from '@effect/platform-node/NodeServices';
import * as Arr from 'effect/Array';
import * as Config from 'effect/Config';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Layer from 'effect/Layer';
import * as Path from 'effect/Path';
import * as Rec from 'effect/Record';
import type * as Redacted from 'effect/Redacted';
import * as Schema from 'effect/Schema';

import { favoriteKcal } from '../src/rules/favorite.ts';
import { totalsOf } from '../src/rules/meal.ts';
import * as kept from '../test/Export.kept.ts';

/**
 * Writes `Export.golden.json`: what the server before the rebuild exports of
 * the person of `Export.kept.ts`. It writes them in an empty PostgreSQL
 * database, migrated by that server, and runs that server's own export, from a
 * checkout of 56d77f2 with its dependencies installed:
 *
 *     DATABASE_URL=postgresql://… bun scripts/capture-export.ts /path/to/that/checkout
 */

interface OldDatabase {
  readonly insert: (table: unknown) => { readonly values: (rows: unknown) => Effect.Effect<unknown, Error> };
}
interface OldExport {
  readonly read: (person: string) => Effect.Effect<unknown, Error>;
}

const date = (at: number | string) => DateTime.toDateUtc(DateTime.makeUnsafe(at));

const capture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const url = yield* Config.Redacted('DATABASE_URL');
  const checkout = process.argv[2];
  if (checkout === undefined) return yield* Effect.die('Give the path of a checkout from before the rebuild.');
  const load = <Module>(file: string) =>
    Effect.promise((): Promise<Module> => import(path.resolve(checkout, 'packages/gloups-server/src', file)));

  const { Database, databaseLayer } = yield* load<{
    readonly Database: Context.Key<'Database', OldDatabase>;
    readonly databaseLayer: (url: Redacted.Redacted<string>) => Layer.Layer<'Database', Error>;
  }>('db/database.ts');
  const { AccountExport } = yield* load<{ readonly AccountExport: Context.Key<'AccountExport', OldExport> }>(
    'account/application/account-export.ts',
  );
  const { accountExportLayer } = yield* load<{
    readonly accountExportLayer: Layer.Layer<'AccountExport', never, 'Database'>;
  }>('account/infrastructure/account-export.ts');
  const tables = yield* load<Readonly<Record<string, unknown>>>('db/schema.ts');

  const old = yield* Layer.build(accountExportLayer.pipe(Layer.provideMerge(databaseLayer(url))));
  const { person: userId } = kept;
  const exported = yield* Effect.gen(function* () {
    const db = yield* Database;
    const insert = (table: string, rows: readonly object[]) => db.insert(tables[table]).values(rows);
    yield* insert('user', [
      {
        id: userId,
        email: `${userId}@example.test`,
        createdAt: date(kept.createdAt),
        tier: 'paid',
        healthConsentVersion: kept.consent.version,
        healthConsentAt: date(kept.consent.givenAt),
        ...kept.kitchen,
        pantry: kept.pantry,
      },
    ]);
    yield* insert(
      'account',
      Arr.map(kept.signInWays, (providerId, index) => ({
        id: providerId,
        userId,
        providerId,
        accountId: userId,
        createdAt: date(kept.createdAt + index),
      })),
    );
    yield* insert('profile', [{ userId, ...kept.profile }]);
    const meals = Arr.flatten(Rec.values(kept.meals));
    yield* insert(
      'meal',
      Arr.map(meals, ({ items: _items, ...meal }) => ({
        ...meal,
        ...totalsOf({ ...meal, items: _items }),
        eatenAt: date(meal.eatenAt),
        status: 'analyzed',
        userId,
      })),
    );
    yield* insert(
      'mealItem',
      Arr.flatMap(meals, (meal) =>
        Arr.map(meal.items, ({ name, portion }, position) => ({ mealId: meal.id, name, ...portion, position })),
      ),
    );
    yield* insert(
      'weightEntry',
      Arr.map(kept.weighIns, ({ at, ...one }) => ({ userId, ...one, measuredAt: date(at) })),
    );
    yield* insert(
      'activityDay',
      Arr.map(kept.activity, (day) => ({ userId, ...day, date: date(day.date) })),
    );
    yield* insert(
      'plannedMeal',
      Arr.flatMap(Rec.toEntries(kept.plans), ([day, plans]) =>
        Arr.map(plans, (plan) => ({ userId, ...plan, date: date(day) })),
      ),
    );
    yield* insert(
      'favorite',
      Arr.map(kept.favorites, ({ favorite, pinnedAt }) => ({
        ...favorite,
        userId,
        items: Arr.map(favorite.items, ({ hidden, name, portion }) => ({ name, hidden, ...portion })),
        totalKcal: favoriteKcal(favorite.items),
        createdAt: date(pinnedAt),
      })),
    );
    yield* Effect.forEach(
      Arr.flatten(kept.talks),
      ({ at, ...message }) => insert('coachMessage', [{ userId, ...message, createdAt: date(at) }]),
      { concurrency: 1, discard: true },
    );
    return yield* (yield* AccountExport).read(userId);
  }).pipe(Effect.provideContext(old));

  const json = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown, { space: 2 }))(exported);
  yield* fs.writeFileString(path.join(import.meta.dirname, '../test/Export.golden.json'), `${json}\n`);
});

NodeRuntime.runMain(capture.pipe(Effect.scoped, Effect.provide(NodeServices.layer)));
