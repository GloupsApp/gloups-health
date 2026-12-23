import { Database } from 'bun:sqlite';
import { fromApiToken } from '@distilled.cloud/cloudflare/Credentials';
import { BunServices } from '@effect/platform-bun';
import { RuntimeContext } from 'alchemy';
import { afterAll, beforeEach, expect, it } from 'bun:test';
import { Array as Arr, ConfigProvider, Console, DateTime, Effect, FileSystem, Redacted, Schema, String as Str } from 'effect';
import { Command } from 'effect/cli';
import { FetchHttpClient } from 'effect/http';
import { spendCommand } from '../../scripts/spend-report.ts';

const ACCOUNT = '00000000000000000000000000000000';
const DATABASE = '22222222-2222-4222-8222-222222222222';

let accounts: Database;
beforeEach(() =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const sql = yield* fs.readFileString(`${import.meta.dirname}/../../migrations/accounts/0001_ai_spend.sql`);
    accounts = new Database(':memory:');
    accounts.run('CREATE TABLE "user" (id text PRIMARY KEY)');
    accounts.run(sql);
  }).pipe(Effect.provide(BunServices.layer), Effect.runPromise),
);

const Query = Schema.fromJsonString(
  Schema.Struct({ sql: Schema.String, params: Schema.Array(Schema.Union([Schema.String, Schema.Finite])) }),
);

/** Cloudflare's door to one database. */
const answer = Effect.fnUntraced(function* (request: Request) {
  if (new URL(request.url).pathname !== `/accounts/${ACCOUNT}/d1/database/${DATABASE}/query`) {
    return new Response(null, { status: 404 });
  }
  const text = yield* Effect.promise(() => request.text());
  const { sql, params } = yield* Schema.decodeEffect(Query)(text);
  const results = accounts.query(sql).all(...params);
  return Response.json({ success: true, errors: [], messages: [], result: [{ success: true, results, meta: {} }] });
});

const cloudflare = Bun.serve({ port: 0, fetch: (request) => Effect.runPromise(answer(request)) });
afterAll(() => cloudflare.stop(true));

/** What the owner reads. */
const report = Effect.fnUntraced(
  function* (options: readonly string[]) {
    const lines: string[] = [];
    const real = yield* Console.Console;
    const heard = Object.assign(Object.create(real) as Console.Console, { log: (line: string) => lines.push(line) });
    yield* Command.runWith(spendCommand, { version: 'test' })(['--database', DATABASE, ...options]).pipe(
      Effect.provideService(Console.Console, heard),
    );
    return Arr.join(lines, '\n');
  },
  Effect.provide([
    fromApiToken({ apiToken: Redacted.make('synthetic'), apiBaseUrl: Str.replace(cloudflare.url.href, /\/$/, '') }),
    FetchHttpClient.layer,
    BunServices.layer,
    RuntimeContext.phantom,
    ConfigProvider.layer(ConfigProvider.fromEnv({ env: { CLOUDFLARE_ACCOUNT_ID: ACCOUNT } })),
  ]),
);

const spent = Effect.fnUntraced(function* (daysAgo: number, person: string | null, purpose: string, usd: number) {
  const now = yield* DateTime.now;
  const at = now.pipe(DateTime.subtract({ days: daysAgo }), DateTime.toEpochMillis);
  if (person !== null) accounts.query('INSERT OR IGNORE INTO "user" VALUES (?)').run(person);
  accounts
    .query(`INSERT INTO ai_spend VALUES (lower(hex(randomblob(16))), ?, ?, 'model', 1, 1, 0, 0, ?, 4000, ?)`)
    .run(person, purpose, usd, at);
});

it('says what each purpose and each person cost, the dearest first', () =>
  Effect.gen(function* () {
    yield* spent(1, 'sam-0123456789', 'photo', 1);
    yield* spent(2, 'sam-0123456789', 'photo', 2);
    yield* spent(3, 'alex', 'coach', 0.5);
    yield* spent(3, null, 'macros', 0.01);
    yield* spent(40, 'alex', 'week', 100);
    const text = yield* report(['--days', '15']);
    expect(text).toBe(
      Arr.join(
        [
          '4 calls, $3.51 in 15 days',
          '\nBy purpose',
          '  photo             2 calls  $3.00  $1.5000 a call  4 s',
          '  coach             1 calls  $0.50  $0.5000 a call  4 s',
          '  macros            1 calls  $0.01  $0.0100 a call  4 s',
          '\nBy person',
          '  sam-01234567      2 calls  $3.00  $6.00 a month at this rate',
          '  alex              1 calls  $0.50  $1.00 a month at this rate',
          '  no account        1 calls  $0.01  $0.02 a month at this rate',
        ],
        '\n',
      ),
    );
  }).pipe(Effect.runPromise));

it('says so when nothing was spent', () =>
  report([]).pipe(
    Effect.map((text) => expect(text).toBe('0 calls, $0.00 in 30 days')),
    Effect.runPromise,
  ));
