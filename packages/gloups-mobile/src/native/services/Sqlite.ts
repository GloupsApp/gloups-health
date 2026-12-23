// Expo's native SQLite classes. A file in `Documents/SQLite/` that an earlier
// build wrote opens as it is.
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Rec from "effect/Record";
import type * as Scope from "effect/Scope";
import * as Str from "effect/String";

import { type Calls, expo, type NativeError } from "./Module.ts";

export type Value = string | number | null;

/** A row by column name. The reader decodes it: nothing checks its shape. */
export type Row = Readonly<Record<string, Value>>;

export interface Connection {
  readonly all: (
    sql: string,
    ...values: readonly Value[]
  ) => Effect.Effect<readonly Row[], NativeError>;
  readonly run: (
    sql: string,
    ...values: readonly Value[]
  ) => Effect.Effect<void, NativeError>;
  /** Runs one statement for each row of values, prepared once. */
  readonly runEach: (
    sql: string,
    rows: Iterable<readonly Value[]>
  ) => Effect.Effect<void, NativeError>;
}

export interface Database extends Connection {
  /**
   * Keeps every write of `use`, or none. It has a connection of its own, so
   * reads made meanwhile do not see it half done.
   */
  readonly transaction: <A, E, R>(
    use: (connection: Connection) => Effect.Effect<A, E, R>
  ) => Effect.Effect<A, E | NativeError, R>;
}

export class Sqlite extends Context.Service<
  Sqlite,
  {
    /** Opens a database by its file name, or creates it, until the scope closes. */
    readonly open: (
      name: string
    ) => Effect.Effect<Database, NativeError, Scope.Scope>;
  }
>()("@gloups/mobile/native/services/Sqlite") {}

export interface NativeDatabase {
  readonly initAsync: () => Promise<void>;
  readonly closeAsync: () => Promise<void>;
  readonly execAsync: (sql: string) => Promise<void>;
  readonly prepareAsync: (
    statement: NativeStatement,
    sql: string
  ) => Promise<unknown>;
}

export interface NativeStatement {
  readonly runAsync: (
    database: NativeDatabase,
    values: Readonly<Record<string, Value>>,
    blobs: object,
    byPosition: boolean
  ) => Promise<{ readonly firstRowValues: readonly Value[] | null }>;
  readonly getColumnNamesAsync: () => Promise<readonly string[]>;
  /** The rows after the first, which `runAsync` already answered. */
  readonly getAllAsync: (
    database: NativeDatabase
  ) => Promise<readonly (readonly Value[])[]>;
  readonly finalizeAsync: (database: NativeDatabase) => Promise<void>;
}

export interface ExpoSqlite {
  readonly defaultDatabaseDirectory: string;
  readonly ensureDatabasePathExistsAsync: (path: string) => Promise<void>;
  readonly NativeDatabase: new (
    path: string,
    options: { readonly useNewConnection?: boolean }
  ) => NativeDatabase;
  readonly NativeStatement: new () => NativeStatement;
}

const native = expo<ExpoSqlite>("ExpoSQLite");

/** Native ends a call whoever waits for it, so what comes next waits too. */
const sqlite: Calls<ExpoSqlite> = (method, use) =>
  Effect.uninterruptible(native(method, use));

const connect = (path: string, options: { useNewConnection?: boolean }) =>
  Effect.acquireRelease(
    Effect.tap(
      sqlite("open", (module) => new module.NativeDatabase(path, options)),
      (database) => sqlite("open", () => database.initAsync())
    ),
    (database) => Effect.ignore(sqlite("close", () => database.closeAsync()))
  );

const execute = (database: NativeDatabase, sql: string) =>
  sqlite("execute", () => database.execAsync(sql));

const prepare = (database: NativeDatabase, sql: string) =>
  Effect.acquireRelease(
    Effect.tap(
      sqlite("prepare", (module) => new module.NativeStatement()),
      (statement) =>
        sqlite("prepare", () => database.prepareAsync(statement, sql))
    ),
    (statement) =>
      Effect.ignore(sqlite("finalize", () => statement.finalizeAsync(database)))
  );

/** Native takes the values keyed by their position, as `{ 0: "a", 1: 2 }`. */
const step = (
  database: NativeDatabase,
  statement: NativeStatement,
  values: readonly Value[]
) =>
  sqlite("run", () =>
    statement.runAsync(
      database,
      Rec.fromEntries(
        Arr.map(values, (value, position) => [`${position}`, value] as const)
      ),
      {},
      true
    )
  );

const connection = (database: NativeDatabase): Connection => {
  const runEach: Connection["runEach"] = (sql, rows) =>
    prepare(database, sql).pipe(
      Effect.flatMap((statement) =>
        Effect.forEach(rows, (values) => step(database, statement, values), {
          concurrency: 1,
          discard: true,
        })
      ),
      Effect.scoped
    );

  return {
    all: Effect.fnUntraced(function* (sql, ...values) {
      const statement = yield* prepare(database, sql);
      const { firstRowValues: first } = yield* step(
        database,
        statement,
        values
      );

      // A statement that writes has no row, and asking for more runs it again.
      if (first === null || Arr.isReadonlyArrayEmpty(first)) {
        return [];
      }

      const columns = yield* sqlite("columns", () =>
        statement.getColumnNamesAsync()
      );
      const others = yield* sqlite("rows", () =>
        statement.getAllAsync(database)
      );

      return Arr.map([first, ...others], (row): Row =>
        Rec.fromEntries(Arr.zip(columns, row))
      );
    }, Effect.scoped),
    run: (sql, ...values) => runEach(sql, [values]),
    runEach,
  };
};

export const layer = Layer.succeed(
  Sqlite,
  Sqlite.of({
    open: Effect.fnUntraced(function* (name) {
      const directory = yield* sqlite("directory", (module) =>
        Str.replace(module.defaultDatabaseDirectory, /\/*$/u, "")
      );
      const path = `${directory}/${name}`;
      yield* sqlite("directory", (module) =>
        module.ensureDatabasePathExistsAsync(path)
      );

      const database = yield* connect(path, {});

      return {
        ...connection(database),
        transaction: (use) =>
          connect(path, { useNewConnection: true }).pipe(
            Effect.flatMap((own) => {
              const rollback = Effect.ignore(execute(own, "ROLLBACK"));

              return Effect.acquireUseRelease(
                execute(own, "BEGIN"),
                () => use(connection(own)),
                (_, exit) =>
                  Exit.isSuccess(exit)
                    ? Effect.onError(execute(own, "COMMIT"), () => rollback)
                    : rollback
              );
            }),
            Effect.scoped
          ),
      };
    }),
  })
);
