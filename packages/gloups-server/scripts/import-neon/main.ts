/**
 * Moves everything the old database holds to the new API. docs/cutover.md says
 * when to run it, what it answers and what to do then.
 *
 *   bun packages/gloups-server/scripts/import-neon/main.ts --dry-run
 *   bun packages/gloups-server/scripts/import-neon/main.ts --apply  [--api <address>]
 *   bun packages/gloups-server/scripts/import-neon/main.ts --verify [--api <address>] [--without-photos]
 *   bun packages/gloups-server/scripts/import-neon/main.ts --erased [--api <address>]
 *
 * Reads NEON_DATABASE_URL, and GLOUPS_IMPORT_SECRET for all but --dry-run.
 * It only ever reads the old database. It prints the names of tables, counts,
 * ids and digests, and nothing that a person said, weighs or ate.
 */
import { BunRuntime, BunServices } from '@effect/platform-bun';
import { PgClient } from '@effect/sql-pg';
import { Array as Arr, Cause, Config, Console, Effect, Layer, Predicate, References, Schema } from 'effect';
import { Command, Flag } from 'effect/cli';
import { Digest } from 'effect/crypto';
import { PROD_API_URL } from '../../src/Settings.ts';
import { applied, checked, erased, rehearsed } from './steps.ts';
import { ImportStopped } from './stopped.ts';

const step = (name: string, description: string) =>
  Flag.Boolean(name).pipe(Flag.withDefault(false), Flag.withDescription(description));

/** What went wrong, in no more words than its kind: a message can quote the row it failed on. */
function kindOf(error: unknown): string {
  if (!Predicate.isObject(error)) return 'a failure without a name';
  const { _tag, name, reason, response } = error as Readonly<Record<string, unknown>>;
  const parts = [
    _tag ?? name ?? 'Error',
    ...(Predicate.isObject(reason) ? [(reason as Readonly<Record<string, unknown>>)['_tag']] : []),
    ...(Predicate.isObject(response) ? [(response as Readonly<Record<string, unknown>>)['status']] : []),
  ];
  return Arr.join(Arr.map(Arr.filter(parts, Predicate.isNotUndefined), String), ' ');
}

const isStopped = Schema.is(ImportStopped);

const explain = (error: unknown) => {
  if (isStopped(error)) return error.message;
  if (error instanceof Config.ConfigError) return 'Set NEON_DATABASE_URL, and for all but --dry-run GLOUPS_IMPORT_SECRET.';
  return `Stopped by ${kindOf(error)}.`;
};

/** Says why it stops, and nothing else: the runtime would print the whole failure. */
const told = (cause: Cause.Cause<unknown>) =>
  Cause.hasInterruptsOnly(cause)
    ? Effect.interrupt
    : Effect.suspend(() => {
        const message = cause.pipe(Cause.squash, explain);
        return Effect.andThen(Console.error(message), Effect.fail(ImportStopped.make({ message })));
      });

const run = Effect.fn('run')(
  function* (asked: {
    readonly dryRun: boolean;
    readonly apply: boolean;
    readonly verify: boolean;
    readonly erased: boolean;
    readonly api: string;
    readonly withoutPhotos: boolean;
  }) {
    const steps = Arr.flatMap(
      [
        [asked.dryRun, rehearsed],
        [asked.apply, applied],
        [asked.verify, checked],
        [asked.erased, erased],
      ] as const,
      ([chosen, one]) => (chosen ? [one] : []),
    );
    const [only, ...others] = steps;
    if (only === undefined || others.length > 0) {
      return yield* ImportStopped.make({ message: 'Give one of --dry-run, --apply, --verify and --erased.' });
    }
    const old = yield* Layer.build(PgClient.layerConfig({ url: Config.Redacted('NEON_DATABASE_URL') }));
    yield* only(asked).pipe(Effect.provideContext(old));
  },
  Effect.scoped,
  Effect.catchCause(told),
  // The journal's own lines name people, and tell the owner nothing.
  Effect.provideService(References.MinimumLogLevel, 'None'),
);

const command = Command.make(
  'import-neon',
  {
    dryRun: step('dry-run', 'Rehearse in this process, and write nothing'),
    apply: step('apply', 'Copy what is not there yet'),
    verify: step('verify', 'Hold the copy against the old database, and write nothing'),
    erased: step('erased', 'Say who asked the new server to forget them, and what was closed there'),
    api: Flag.String('api').pipe(Flag.withDefault(PROD_API_URL), Flag.withDescription('Where the new API answers')),
    withoutPhotos: step('without-photos', 'Do not look for the photos: a rehearsal has none'),
  },
  run,
).pipe(Command.withDescription('Moves everything the old database holds to the new API.'));

if (import.meta.main) {
  Command.run(command, { version: '1.0.0' }).pipe(Effect.provide([BunServices.layer, Digest.layerWebCrypto]), BunRuntime.runMain);
}
