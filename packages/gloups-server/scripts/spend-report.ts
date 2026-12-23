/**
 * What the model has cost, by purpose and by person, so that the price of
 * opening the app to more people is read rather than guessed.
 *
 *   bun packages/gloups-server/scripts/spend-report.ts --database <id of AccountsDb> [--days 30]
 *
 * Reads CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN, whose token needs "D1 Read".
 */
import { makeHttpQueryDatabaseClient } from '@alchemy.run/cloudflare/D1/QueryDatabaseHttpClient';
import { type Credentials, CredentialsFromEnv } from '@distilled.cloud/cloudflare/Credentials';
import { BunRuntime, BunServices } from '@effect/platform-bun';
import { RuntimeContext } from 'alchemy';
import { Array as Arr, Clock, Config, Console, Duration, Effect, Schema, String as Str } from 'effect';
import { Command, Flag } from 'effect/cli';
import { FetchHttpClient, type HttpClient } from 'effect/http';

const Spent = Schema.Struct({
  /** A purpose, or a person's id: null when the account is gone, or the call was nobody's. */
  label: Schema.NullOr(Schema.String),
  calls: Schema.Int,
  usd: Schema.Finite,
  seconds: Schema.Finite,
});
const readSpent = Schema.decodeUnknownEffect(Schema.Array(Spent));

const spentBy = (column: 'purpose' | '"userId"') =>
  `SELECT ${column} AS label, count(*) AS calls, sum("costUsd") AS usd, avg("durationMs") / 1000 AS seconds
   FROM ai_spend WHERE "createdAt" >= ? GROUP BY ${column} ORDER BY usd DESC`;

const dollars = (usd: number, digits = 2) => `$${usd.toFixed(digits)}`;
const MONTH = 30;
/** Of the people, the ones who cost the most. */
const PEOPLE = 10;

const report = Effect.fn('report')(function* (options: { readonly database: string; readonly days: number }) {
  const access = yield* Effect.context<Credentials | HttpClient.HttpClient>();
  const accountId = yield* Config.NonEmptyString('CLOUDFLARE_ACCOUNT_ID');
  const db = makeHttpQueryDatabaseClient(
    { authorize: Effect.provideContext(access), accountId },
    Effect.succeed(options.database),
  );
  const now = yield* Clock.currentTimeMillis;
  const since = now - Duration.toMillis(Duration.days(options.days));
  const spent = (column: 'purpose' | '"userId"') =>
    db
      .prepare(spentBy(column))
      .bind(since)
      .all()
      .pipe(Effect.flatMap(({ results }) => readSpent(results)));

  const purposes = yield* spent('purpose');
  const people = yield* spent('"userId"');
  const calls = Arr.reduce(purposes, 0, (sum, one) => sum + one.calls);
  const total = Arr.reduce(purposes, 0, (sum, one) => sum + one.usd);
  yield* Console.log(`${calls} calls, ${dollars(total)} in ${options.days} days`);
  if (calls === 0) return;

  yield* Console.log('\nBy purpose');
  for (const { label, calls: times, usd, seconds } of purposes) {
    yield* Console.log(
      `  ${Str.padEnd(label ?? '', 12)} ${Str.padStart(String(times), 6)} calls  ${dollars(usd)}  ` +
        `${dollars(usd / times, 4)} a call  ${Math.round(seconds)} s`,
    );
  }
  yield* Console.log('\nBy person');
  for (const { label, calls: times, usd } of Arr.take(people, PEOPLE)) {
    yield* Console.log(
      `  ${Str.padEnd(Str.slice(label ?? 'no account', 0, 12), 12)} ${Str.padStart(String(times), 6)} calls  ` +
        `${dollars(usd)}  ${dollars((usd / options.days) * MONTH)} a month at this rate`,
    );
  }
});

export const spendCommand = Command.make(
  'spend-report',
  {
    database: Flag.String('database').pipe(Flag.withDescription("The accounts' database, by its id at Cloudflare")),
    days: Flag.Int('days').pipe(
      Flag.withSchema(Schema.Int.check(Schema.isGreaterThan(0))),
      Flag.withDefault(MONTH),
      Flag.withDescription('How far back to look'),
    ),
  },
  report,
).pipe(Command.withDescription('Says what the model has cost, by purpose and by person.'));

if (import.meta.main) {
  Command.run(spendCommand, { version: '1.0.0' }).pipe(
    Effect.provide([CredentialsFromEnv, FetchHttpClient.layer, BunServices.layer, RuntimeContext.phantom]),
    BunRuntime.runMain,
  );
}
