import { AsyncLocalStorage } from 'node:async_hooks';
import type { BetterAuthOptions } from 'better-auth';
import { type CleanedWhere, type CustomAdapter, type DBAdapter, createAdapterFactory } from 'better-auth/adapters';
import {
  type SQL,
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  ne,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { type Context, Data, Effect } from 'effect';
import type { Database } from '../../db/database';
import {
  account,
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthClientResource,
  oauthConsent,
  oauthRefreshToken,
  oauthResource,
  session,
  user,
  verification,
} from '../../db/schema';

/** Better Auth's models, by the names it knows them under. */
const tables: Record<string, PgTable> = {
  user,
  session,
  account,
  verification,
  oauthClient,
  oauthResource,
  oauthClientResource,
  oauthRefreshToken,
  oauthAccessToken,
  oauthConsent,
  oauthClientAssertion,
};

type Row = Record<string, unknown>;
type Runner = <A>(effect: Effect.Effect<A>) => Promise<A>;

/** Thrown by Better Auth inside a transaction: it rolls the transaction back, then leaves as it came. */
class BetterAuthFailure extends Data.TaggedError('BetterAuthFailure')<{ readonly cause: unknown }> {}

function tableOf(model: string): PgTable {
  const table = tables[model];
  if (table === undefined) throw new Error(`Better Auth asked for an unknown model: ${model}`);
  return table;
}

function columnOf(table: PgTable, field: string): PgColumn {
  const column = getTableColumns(table)[field];
  if (column === undefined) throw new Error(`Better Auth asked for an unknown field: ${field}`);
  // Every table here is a Postgres table, so every column is a Postgres column.
  return column as PgColumn;
}

/** A value meant literally in a LIKE pattern. */
function literal(value: string) {
  return value.replace(/[\\%_]/g, (sign) => `\\${sign}`);
}

function condition(table: PgTable, where: CleanedWhere): SQL {
  const column = columnOf(table, where.field);
  const { value } = where;
  const insensitive = where.mode === 'insensitive' && typeof value === 'string';
  const pattern = (text: string) => (insensitive ? ilike(column, text) : like(column, text));
  switch (where.operator) {
    case 'in':
      return inArray(column, Array.isArray(value) ? value : [value]);
    case 'not_in':
      return notInArray(column, Array.isArray(value) ? value : [value]);
    case 'contains':
      return pattern(`%${literal(String(value))}%`);
    case 'starts_with':
      return pattern(`${literal(String(value))}%`);
    case 'ends_with':
      return pattern(`%${literal(String(value))}`);
    case 'lt':
      return lt(column, value);
    case 'lte':
      return lte(column, value);
    case 'gt':
      return gt(column, value);
    case 'gte':
      return gte(column, value);
    case 'ne':
      if (value === null) return isNotNull(column);
      return insensitive ? sql`lower(${column}) <> lower(${value})` : ne(column, value);
    default:
      if (value === null) return isNull(column);
      return insensitive ? sql`lower(${column}) = lower(${value})` : eq(column, value);
  }
}

/** Every AND clause must hold, and at least one OR clause when there are any. */
function clause(table: PgTable, where: readonly CleanedWhere[] | undefined): SQL | undefined {
  if (where === undefined || where.length === 0) return undefined;
  const all = where.filter((w) => w.connector !== 'OR').map((w) => condition(table, w));
  const any = where.filter((w) => w.connector === 'OR').map((w) => condition(table, w));
  return and(...all, any.length > 0 ? or(...any) : undefined);
}

/** The columns Better Auth asked for, or all of them. */
function selection(table: PgTable, select: readonly string[] | undefined) {
  if (select === undefined || select.length === 0) return undefined;
  return Object.fromEntries(select.map((field) => [field, columnOf(table, field)]));
}

/** At most one row: Better Auth's single-row writes must never touch a second. */
function oneRow(db: Database['Service'], table: PgTable, where: SQL | undefined) {
  const id = columnOf(table, 'id');
  return inArray(id, db.select({ id }).from(table).where(where).limit(1));
}

function queries(db: Database['Service'], run: Runner): CustomAdapter {
  // A failed query is ours to see, as a defect, and Better Auth answers it with a 500.
  const rows = <E>(effect: Effect.Effect<unknown, E>) => run(Effect.orDie(effect)) as Promise<Row[]>;

  return {
    create: async ({ model, data }) => {
      const table = tableOf(model);
      const [created] = await rows(db.insert(table).values(data).returning());
      return created as typeof data;
    },
    findOne: async ({ model, where, select }) => {
      const table = tableOf(model);
      const picked = selection(table, select);
      const found = picked === undefined ? db.select().from(table) : db.select(picked).from(table);
      const [row] = await rows(found.where(clause(table, where)).limit(1));
      return (row ?? null) as never;
    },
    findMany: async ({ model, where, limit, select, sortBy, offset }) => {
      const table = tableOf(model);
      const picked = selection(table, select);
      const base = (picked === undefined ? db.select().from(table) : db.select(picked).from(table))
        .where(clause(table, where))
        .$dynamic();
      const sorted =
        sortBy === undefined
          ? base
          : base.orderBy((sortBy.direction === 'desc' ? desc : asc)(columnOf(table, sortBy.field)));
      const found = await rows(sorted.limit(limit).offset(offset ?? 0));
      return found as never[];
    },
    count: async ({ model, where }) => {
      const table = tableOf(model);
      const [counted] = await rows(db.select({ total: count() }).from(table).where(clause(table, where)));
      return Number(counted?.total ?? 0);
    },
    update: async ({ model, where, update }) => {
      const table = tableOf(model);
      const [updated] = await rows(
        db
          .update(table)
          .set(update as Row)
          .where(oneRow(db, table, clause(table, where)))
          .returning(),
      );
      return (updated ?? null) as never;
    },
    updateMany: async ({ model, where, update }) => {
      const table = tableOf(model);
      const id = columnOf(table, 'id');
      const updated = await rows(db.update(table).set(update).where(clause(table, where)).returning({ id }));
      return updated.length;
    },
    delete: async ({ model, where }) => {
      const table = tableOf(model);
      await rows(db.delete(table).where(clause(table, where)).returning({ id: columnOf(table, 'id') }));
    },
    deleteMany: async ({ model, where }) => {
      const table = tableOf(model);
      const deleted = await rows(db.delete(table).where(clause(table, where)).returning({ id: columnOf(table, 'id') }));
      return deleted.length;
    },
    consumeOne: async ({ model, where }) => {
      const table = tableOf(model);
      const [consumed] = await rows(db.delete(table).where(oneRow(db, table, clause(table, where))).returning());
      return (consumed ?? null) as never;
    },
    incrementOne: async ({ model, where, increment, set }) => {
      const table = tableOf(model);
      const changes: Row = { ...set };
      for (const [field, delta] of Object.entries(increment)) {
        const column = columnOf(table, field);
        changes[field] = sql`${column} + ${delta}`;
      }
      const guard = clause(table, where);
      const [updated] = await rows(
        db
          .update(table)
          .set(changes)
          .where(and(guard, oneRow(db, table, guard)))
          .returning(),
      );
      return (updated ?? null) as never;
    },
  };
}

/**
 * Better Auth's tables, read and written through the API's own database. Each
 * call runs in the Effect context of the request that made it, so its queries
 * join that request's trace; Better Auth's transactions are the database's own.
 */
export function betterAuthDatabase(db: Database['Service'], fallback: Context.Context<never>) {
  const current = new AsyncLocalStorage<Context.Context<never>>();
  const run: Runner = (effect) => Effect.runPromiseWith(current.getStore() ?? fallback)(effect);

  let options: BetterAuthOptions | undefined;
  const config = {
    adapterId: 'gloups-effect-drizzle',
    adapterName: 'Gloups Effect Drizzle',
    supportsJSON: true,
    supportsArrays: true,
    supportsNumericIds: false,
  } as const;

  const transaction = <R>(callback: (trx: Omit<DBAdapter, 'transaction'>) => Promise<R>) =>
    run(
      db
        .transaction(() =>
          Effect.flatMap(Effect.context<never>(), (inside) =>
            Effect.tryPromise({
              try: () => {
                const within: Runner = (effect) => Effect.runPromiseWith(inside)(effect);
                const adapter = createAdapterFactory({
                  config: { ...config, transaction: false },
                  adapter: () => queries(db, within),
                });
                if (options === undefined) throw new Error('Better Auth opened a transaction before it started');
                return callback(adapter(options));
              },
              catch: (cause) => new BetterAuthFailure({ cause }),
            }),
          ),
        )
        .pipe(
          // Better Auth's own failures carry its answer, so they reach it unchanged.
          Effect.catchTag('BetterAuthFailure', ({ cause }) => Effect.die(cause)),
          Effect.orDie,
        ),
    );

  const factory = createAdapterFactory({
    config: { ...config, transaction },
    adapter: () => queries(db, run),
  });

  return {
    database: (betterAuthOptions: BetterAuthOptions) => {
      options = betterAuthOptions;
      return factory(betterAuthOptions);
    },
    /** Runs Better Auth inside this effect's context. */
    within: <A>(promise: () => Promise<A>) =>
      Effect.flatMap(Effect.context<never>(), (context) => Effect.promise(() => current.run(context, promise))),
  };
}
