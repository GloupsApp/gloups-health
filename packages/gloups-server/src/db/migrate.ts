import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/effect-postgres/migrator';
import { Effect, Path } from 'effect';
import { databaseUrl } from '../config';
import { Database, databaseLayer } from './database';

function applyMigrations(db: Database['Service']) {
  return db.transaction(() =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const migrationsFolder = path.resolve(import.meta.dirname, '../../drizzle');
      yield* db.execute(sql`SELECT pg_advisory_xact_lock(hashtext('gloups:drizzle:migrate'))`);
      yield* migrate(db, { migrationsFolder });
    }),
  );
}

await Effect.runPromise(
  Effect.gen(function* () {
    const url = yield* databaseUrl;
    yield* Database.pipe(Effect.flatMap(applyMigrations), Effect.provide(databaseLayer(url)));
  }).pipe(Effect.provide(Path.layer)),
);
