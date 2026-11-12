import { PgClient } from '@effect/sql-pg';
import { sql } from 'drizzle-orm';
import { makeWithDefaults } from 'drizzle-orm/effect-postgres';
import { Context, Data, Effect, Layer, type Pool, Redacted } from 'effect';
import { databaseUrl } from '../config';
import { relations } from './relations';

const makeDatabase = makeWithDefaults({ relations });

export type Database = Effect.Success<typeof makeDatabase>;

export const Database = Context.Service<Database>('gloups/db/Database');

/** How the connections are being used, for metrics. */
export class DatabasePool extends Context.Service<DatabasePool, { readonly stats: Effect.Effect<Pool.Stats> }>()(
  'gloups/db/DatabasePool',
) {}

export class DatabaseUrlError extends Data.TaggedError('DatabaseUrlError')<{ readonly message: string }> {}

export function databaseLayer(url: Redacted.Redacted<string>) {
  const client = Layer.unwrap(
    Effect.gen(function* () {
      const parsed = yield* Effect.try({
        try: () => new URL(Redacted.value(url)),
        catch: () => new DatabaseUrlError({ message: 'DATABASE_URL must be a valid PostgreSQL URL' }),
      });
      if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
        return yield* new DatabaseUrlError({ message: 'DATABASE_URL must be a valid PostgreSQL URL' });
      }
      const schemas = parsed.searchParams.getAll('schema');
      if (schemas.some((schema) => schema !== 'public')) {
        return yield* new DatabaseUrlError({ message: 'DATABASE_URL must use the public schema' });
      }
      if (!parsed.searchParams.has('sslmode')) parsed.searchParams.set('sslmode', 'prefer');
      return PgClient.layer({
        url: Redacted.make(parsed.href),
        startupParameters: { timezone: 'UTC', search_path: 'public' },
      });
    }),
  );
  const connectedDatabase = Effect.tap(makeDatabase, (db) => db.execute(sql`select 1`));
  const pool = Layer.effect(
    DatabasePool,
    Effect.map(Effect.service(PgClient.PgClient), ({ poolStats }) => ({ stats: poolStats })),
  );
  return Layer.merge(Layer.effect(Database, connectedDatabase), pool).pipe(Layer.provide(client));
}

export function withDatabase<A>(use: (database: Database) => Promise<A>): Promise<A> {
  return Effect.runPromise(
    Effect.gen(function* () {
      const url = yield* databaseUrl;
      return yield* Database.pipe(
        // A script's own failure is not something to recover from here.
        Effect.flatMap((database) => Effect.promise(() => use(database))),
        Effect.provide(databaseLayer(url)),
      );
    }),
  );
}
