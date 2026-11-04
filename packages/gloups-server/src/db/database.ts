import { PgClient } from '@effect/sql-pg';
import { makeWithDefaults } from 'drizzle-orm/effect-postgres';
import { Context, Data, Effect, Layer, Redacted } from 'effect';
import { databaseUrl } from '../config';
import { relations } from './relations';

const makeDatabase = makeWithDefaults({ relations });

export type Database = Effect.Success<typeof makeDatabase>;

export const Database = Context.Service<Database>('mioum/Database');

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
      return PgClient.layer({ url, startupParameters: { timezone: 'UTC', search_path: 'public' } });
    }),
  );
  return Layer.effect(Database, makeDatabase).pipe(Layer.provide(client));
}

export function withDatabase<A>(use: (database: Database) => Promise<A>): Promise<A> {
  return Effect.runPromise(
    Effect.gen(function* () {
      const url = yield* databaseUrl;
      return yield* Database.pipe(
        Effect.flatMap((database) => Effect.tryPromise(() => use(database))),
        Effect.provide(databaseLayer(url)),
      );
    }),
  );
}
