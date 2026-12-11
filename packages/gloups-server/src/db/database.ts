import { PgClient } from '@effect/sql-pg';
import { sql } from 'drizzle-orm';
import { makeWithDefaults } from 'drizzle-orm/effect-postgres';
import { Array as Arr, Context, Effect, Layer, Redacted, Schema } from 'effect';
import { relations } from './relations';

const makeDatabase = makeWithDefaults({ relations });

export class Database extends Context.Service<Database, Effect.Success<typeof makeDatabase>>()(
  '@gloups/server/db/database',
) {}

export class DatabaseUrlError extends Schema.TaggedError<DatabaseUrlError, { readonly brand: unique symbol }>()(
  'DatabaseUrlError',
  { message: Schema.String },
) {}

export function databaseLayer(url: Redacted.Redacted<string>) {
  const client = Layer.unwrap(
    Effect.gen(function* () {
      const parsed = yield* Effect.try({
        try: () => new URL(Redacted.value(url)),
        catch: () => DatabaseUrlError.make({ message: 'DATABASE_URL must be a valid PostgreSQL URL' }),
      });
      if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
        return yield* DatabaseUrlError.make({ message: 'DATABASE_URL must be a valid PostgreSQL URL' });
      }
      const schemas = parsed.searchParams.getAll('schema');
      if (Arr.some(schemas, (schema) => schema !== 'public')) {
        return yield* DatabaseUrlError.make({ message: 'DATABASE_URL must use the public schema' });
      }
      if (!parsed.searchParams.has('sslmode')) parsed.searchParams.set('sslmode', 'prefer');
      return PgClient.layer({
        url: Redacted.make(parsed.href),
        startupParameters: { timezone: 'UTC', search_path: 'public' },
      });
    }),
  );
  const connectedDatabase = Effect.tap(makeDatabase, (db) => db.execute(sql`select 1`));
  return Layer.effect(Database, connectedDatabase).pipe(Layer.provide(client));
}
