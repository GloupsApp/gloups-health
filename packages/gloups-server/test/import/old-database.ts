import { BunServices } from '@effect/platform-bun';
import { SQL } from 'bun';
import { Array as Arr, Effect, FileSystem, Order, Record as Rec, Schedule, Schema, String as Str } from 'effect';
import type { RawRow } from '../../scripts/import-neon/source.ts';

/** The major version of production. */
const IMAGE = 'postgres:18.7-alpine';
const MIGRATIONS = `${import.meta.dirname}/../../drizzle`;

export interface Ran {
  readonly code: number;
  readonly out: string;
}

/** Runs a program to its end, and gives all it said. */
export const ran = ({ command, env }: { readonly command: string[]; readonly env?: Readonly<Record<string, string>> }) =>
  Effect.promise((): Promise<Ran> => {
    const child = Bun.spawn(command, { stdout: 'pipe', stderr: 'pipe', ...(env === undefined ? {} : { env }) });
    return Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]).then(
      ([out, err, code]) => ({ out: out + err, code }),
    );
  });

const docker = Effect.fnUntraced(function* (...args: readonly string[]) {
  const { code, out } = yield* ran({ command: ['docker', ...args] });
  return code === 0 ? Str.trim(out) : yield* Effect.die(new Error(`docker ${args[0]}: ${out}`));
});

/** The old database, empty, as its own migrations make it, in a container of its own. */
export const startOldDatabase = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const id = yield* Effect.acquireRelease(
    docker(
      'run', '--rm', '--detach', '--publish', '127.0.0.1::5432', '--tmpfs', '/var/lib/postgresql',
      '--env', 'POSTGRES_PASSWORD=synthetic', IMAGE, '-c', 'fsync=off',
    ),
    (container) => docker('rm', '--force', container),
  );
  const address = yield* docker('port', id, '5432/tcp');
  const url = `postgres://postgres:synthetic@${address}/postgres`;
  const sql = yield* Effect.acquireRelease(
    Effect.sync(() => new SQL(url, { max: 1 })),
    (open) => Effect.promise(() => open.close()),
  );
  const run = (statement: string, ...values: readonly unknown[]) =>
    Effect.promise(() => sql.unsafe(statement, [...values]).then((): void => undefined));

  // The image starts its server twice, and the first one hears nobody from outside.
  yield* run('SELECT 1').pipe(Effect.sandbox, Effect.retry({ schedule: Schedule.spaced('250 millis'), times: 120 }), Effect.orDie);
  const folders = yield* fs.readDirectory(MIGRATIONS);
  for (const folder of Arr.sort(Arr.filter(folders, (name) => /^\d+_/u.test(name)), Order.String)) {
    const file = yield* fs.readFileString(`${MIGRATIONS}/${folder}/migration.sql`);
    for (const statement of Str.split(file, '--> statement-breakpoint')) yield* run(statement);
  }
  return { url, run };
}).pipe(Effect.provide(BunServices.layer), Effect.orDie);

export type OldDatabase = Effect.Success<typeof startOldDatabase>;

/** Rows by table, both under the names the old code gives them. */
export type Tables = Readonly<Record<string, readonly RawRow[]>>;

/** `requirePKCE` breaks the rule here as it does in the import. */
const snake = (name: string) =>
  name === 'requirePKCE' ? 'require_pkce' : Str.toLowerCase(Str.replaceAll(name, /([A-Z])/gu, '_$1'));

const toJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** Puts rows in the old database, which fills in its own defaults for the columns they leave out. */
export const put = Effect.fnUntraced(function* (old: OldDatabase, tables: Tables) {
  for (const [table, rows] of Rec.toEntries(tables)) {
    const name = table === 'user' ? 'users' : snake(table);
    for (const row of rows) {
      const columns = Rec.mapKeys(row, snake);
      const names = Arr.join(Arr.map(Rec.keys(columns), (column) => `"${column}"`), ', ');
      const values = yield* toJson(columns);
      yield* old.run(
        `INSERT INTO ${name} (${names}) OVERRIDING SYSTEM VALUE
         SELECT ${names} FROM jsonb_populate_record(null::${name}, $1::text::jsonb)`,
        values,
      );
    }
  }
}, Effect.orDie);
