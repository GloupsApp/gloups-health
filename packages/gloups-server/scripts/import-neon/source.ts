import { PgClient } from '@effect/sql-pg';
import { type Table, TABLES } from '@gloups/domain/Import/PersonRows';
import { AdditiveFacts, Product } from '@gloups/domain/rules/product';
import { Array as Arr, DateTime, Effect, Option, pipe, Record as Rec, Schema, String as Str } from 'effect';
import { ImportStopped } from './stopped.ts';

/** A row as JSON writes it, its columns named as the old code named them. */
export type RawRow = Readonly<Record<string, unknown>>;

/** The tables of what people did, by the name PostgreSQL gives each. */
const PEOPLE: Readonly<Record<Table, string>> = {
  user: 'users',
  subscription: 'subscription',
  profile: 'profile',
  weightEntry: 'weight_entry',
  weightTombstone: 'weight_tombstone',
  activityDay: 'activity_day',
  budgetAdjustment: 'budget_adjustment',
  meal: 'meal',
  mealItem: 'meal_item',
  mealPhoto: 'meal_photo',
  correction: 'correction',
  portionFix: 'portion_fix',
  hungerDay: 'hunger_day',
  fastedMoment: 'fasted_moment',
  plannedMeal: 'planned_meal',
  shoppingItem: 'shopping_item',
  favorite: 'favorite',
  batchCook: 'batch_cook',
  coachMessage: 'coach_message',
  coachLever: 'coach_lever',
};

/** The tables copied row by row. */
const COPIED = {
  session: 'session',
  account: 'account',
  verification: 'verification',
  oauthResource: 'oauth_resource',
  oauthClient: 'oauth_client',
  oauthClientResource: 'oauth_client_resource',
  oauthRefreshToken: 'oauth_refresh_token',
  oauthAccessToken: 'oauth_access_token',
  oauthConsent: 'oauth_consent',
  oauthClientAssertion: 'oauth_client_assertion',
  aiSpend: 'ai_spend',
  product: 'product',
  additive: 'additive',
  analysisCache: 'analysis_cache',
} as const;

/** Every table that is read whole, by the name the old code gave it. */
export const READ = { ...PEOPLE, ...COPIED };
type Read = keyof typeof READ;

/** Counted only: the new catalogue is loaded from its own file. */
const CATALOGUE = 'catalog_entry';

/** Left behind: which migrations Alchemy ran on the old database. It says nothing of anyone. */
const BOOKKEEPING = '__alchemy_migrations';

/** The columns that were looked at and that nothing takes. */
const LEFT: { readonly [T in Read]?: readonly string[] } = {
  // The sign-in library keeps these.
  user: ['email', 'emailVerified', 'name', 'image', 'updatedAt'],
  subscription: ['provider'],
  // The name a phone gave a send.
  meal: ['requestId'],
  mealItem: ['photoId'],
  mealPhoto: ['takenAt'],
  additive: ['fetchedAt'],
  // How often a kept answer was given again, and when it was first.
  analysisCache: ['hits', 'createdAt'],
};

/**
 * The columns of each table that something takes. A sign-in table is not here:
 * its rows are copied whole, and the new database refuses a column it lacks.
 */

const fieldsOf: Readonly<Record<Table, { readonly fields: Readonly<Record<string, unknown>> }>> = TABLES;
const TAKEN: { readonly [T in Read]?: readonly string[] } = {
  ...Rec.map(fieldsOf, ({ fields }) => Rec.keys(fields)),
  product: [...Rec.keys(Product.fields), 'version', 'fetchedAt', 'macrosFilled'],
  additive: Rec.keys(AdditiveFacts.fields),
  analysisCache: ['hash', 'result', 'model'],
  aiSpend: [
    'id',
    'userId',
    'purpose',
    'model',
    'inputTokens',
    'outputTokens',
    'cachedTokens',
    'costUsd',
    'durationMs',
    'createdAt',
  ],
};

const Columns = Schema.Array(Schema.Struct({ table: Schema.String, column: Schema.String, type: Schema.String }));
const readColumns = Schema.decodeUnknownEffect(Columns);
const Found = Schema.Array(Schema.Struct({ row: Schema.Record(Schema.String, Schema.Unknown) }));
const readRows = Schema.decodeUnknownEffect(Found);
const Counted = Schema.Tuple([Schema.Struct({ rows: Schema.Int })]);
const readCount = Schema.decodeUnknownEffect(Counted);

/** `kcal_per100` is `kcalPer100`. One name breaks the rule. */
const camel = (column: string) =>
  column === 'require_pkce'
    ? 'requirePKCE'
    : pipe(Str.split(column, '_'), ([first, ...rest]) => first + Arr.join(Arr.map(rest, Str.capitalize), ''));

/** These columns say no zone, and hold UTC. PostgreSQL drops the zeros that end a fraction. */
const instant = (value: unknown) =>
  typeof value === 'string'
    ? Option.match(DateTime.make(`${value}Z`), { onNone: () => value, onSome: DateTime.formatIso })
    : value;

export interface Source {
  readonly rows: Readonly<Record<Read, readonly RawRow[]>>;
  /** How many products the old national catalogue held. */
  readonly catalogue: number;
}

/**
 * Everything the old database holds, as of one instant: nothing moves between
 * two tables. A table or a column nobody decided about stops it, so that one
 * added since cannot be left behind in silence.
 */
export const readSource = Effect.fn('readSource')(function* () {
  const sql = yield* PgClient.PgClient;
  return yield* sql.withTransaction(
    Effect.gen(function* () {
      yield* sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY`;
      const columns = yield* sql`
        SELECT c.table_name AS "table", c.column_name AS "column", c.data_type AS "type"
        FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
        WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
        ORDER BY 1, c.ordinal_position`.pipe(Effect.flatMap(readColumns));
      const byTable = Arr.groupBy(columns, ({ table }) => table);

      const known = [...Rec.values(READ), CATALOGUE];
      const unknown = Arr.difference(Rec.keys(byTable), [...known, BOOKKEEPING]);
      const missing = Arr.difference(known, Rec.keys(byTable));
      const strangers = Arr.flatMap(Rec.toEntries(READ), ([table, name]) => {
        const taken = TAKEN[table];
        if (taken === undefined) return [];
        const there = Arr.map(byTable[name] ?? [], ({ column }) => camel(column));
        return Arr.map(Arr.difference(there, [...taken, ...(LEFT[table] ?? [])]), (column) => `${name}.${column}`);
      });
      const problems = [
        ...Arr.map(unknown, (table) => `${table} is a table nobody decided about`),
        ...Arr.map(missing, (table) => `${table} is not there`),
        ...Arr.map(strangers, (column) => `${column} is a column nobody decided about`),
      ];
      if (problems.length > 0) {
        return yield* ImportStopped.make({ message: `The old database is not the one expected: ${Arr.join(problems, '; ')}.` });
      }

      const rowsOf = Effect.fnUntraced(function* (name: string) {
        const instants = pipe(
          byTable[name] ?? [],
          Arr.filter(({ type }) => type === 'timestamp without time zone'),
          Arr.map(({ column }) => column),
        );
        // As JSON, so that no driver decides what a date or a list is.
        const found = yield* sql`SELECT to_jsonb(t) AS row FROM ${sql(name)} t`.pipe(Effect.flatMap(readRows));
        return Arr.map(found, ({ row }) =>
          Rec.mapEntries(row, (value, column) => [
            camel(column),
            Arr.contains(instants, column) ? instant(value) : value,
          ]),
        );
      });
      const rows = yield* Effect.all(Rec.map(READ, rowsOf), { concurrency: 1 });
      const [catalogue] = yield* sql`SELECT count(*)::int AS rows FROM ${sql(CATALOGUE)}`.pipe(Effect.flatMap(readCount));
      return { rows, catalogue: catalogue.rows } satisfies Source;
    }),
  );
});
