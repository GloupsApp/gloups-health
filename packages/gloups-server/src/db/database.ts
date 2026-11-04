import { PgClient } from '@effect/sql-pg';
import { makeWithDefaults } from 'drizzle-orm/effect-postgres';
import { Context, Effect, Layer, Redacted } from 'effect';
import { relations } from './relations';

const makeDatabase = makeWithDefaults({ relations });

export type Database = Effect.Success<typeof makeDatabase>;

export const Database = Context.Service<Database>('mioum/Database');

export function databaseLayer(url: string) {
  return Layer.effect(Database, makeDatabase).pipe(
    Layer.provide(
      PgClient.layer({
        url: Redacted.make(url),
        startupParameters: { timezone: 'UTC' },
      }),
    ),
  );
}

export function withDatabase<A>(url: string, use: (database: Database) => Promise<A>): Promise<A> {
  const program = Effect.flatMap(Database, (database) => Effect.tryPromise(() => use(database)));
  return Effect.runPromise(Effect.provide(program, databaseLayer(url)));
}
