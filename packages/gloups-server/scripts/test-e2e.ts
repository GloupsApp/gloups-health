// Runs the end-to-end suite with one worker per core, each on its own copy of
// the database, so files that run at the same time never see each other's
// rows. TEST_DATABASE_URL names a migrated database; it stays untouched and
// serves as the template for the copies, which are dropped afterwards.
//
// usage: bun scripts/test-e2e.ts [bun test options]
import { availableParallelism } from 'node:os';
import { SQL } from 'bun';
import { Config, Effect, Schema, String as Str } from 'effect';

class MissingTestDatabase extends Schema.TaggedError<MissingTestDatabase, { readonly brand: unique symbol }>()(
  'MissingTestDatabase',
  { message: Schema.String },
) {}

const quote = (name: string) => `"${Str.replaceAll(name, '"', '""')}"`;

const main = Effect.gen(function* () {
  const url = yield* Config.String('TEST_DATABASE_URL').pipe(Config.withDefault(''));
  if (url === '') {
    return yield* MissingTestDatabase.make({
      message: 'Set TEST_DATABASE_URL to a disposable, migrated PostgreSQL database.',
    });
  }

  const template = decodeURIComponent(Str.slice(new URL(url).pathname, 1));
  const workers = availableParallelism();
  // test/test-api.ts connects each worker, numbered from 1, to its copy.
  const copies = Array.from({ length: workers }, (_, index) => `${template}_${index + 1}`);

  // Copies are made from the maintenance database: Postgres refuses to copy a
  // template that has open connections.
  const maintenance = new URL(url);
  maintenance.pathname = '/postgres';

  const dropCopies = (sql: SQL) =>
    Effect.forEach(
      copies,
      (copy) => Effect.promise(() => sql.unsafe(`DROP DATABASE IF EXISTS ${quote(copy)} WITH (FORCE)`)),
      { concurrency: 1, discard: true },
    );

  return yield* Effect.acquireUseRelease(
    Effect.sync(() => new SQL(maintenance.toString())),
    (sql) =>
      Effect.gen(function* () {
        yield* dropCopies(sql);
        for (const copy of copies) {
          yield* Effect.promise(() => sql.unsafe(`CREATE DATABASE ${quote(copy)} TEMPLATE ${quote(template)}`));
        }
        // In random order, so a test that leans on what another left behind fails.
        const tests = Bun.spawn(
          ['bun', 'test', './test', `--parallel=${workers}`, '--randomize', ...process.argv.slice(2)],
          { stdio: ['inherit', 'inherit', 'inherit'] },
        );
        return yield* Effect.promise(() => tests.exited);
      }),
    (sql) => dropCopies(sql).pipe(Effect.andThen(Effect.promise(() => sql.close()))),
  );
});

const code = await Effect.runPromise(main);
process.exit(code);
