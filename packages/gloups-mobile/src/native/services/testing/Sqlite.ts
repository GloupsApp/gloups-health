import { DatabaseSync, type StatementSync } from "node:sqlite";

// The phone's SQLite for a test: our own service over Node's, on real files.
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Rec from "effect/Record";

import {
  type ExpoSqlite,
  layer,
  type NativeDatabase,
  type NativeStatement,
  type Sqlite,
  type Value,
} from "../Sqlite.ts";

/** Refuses what `use` throws, as native does. */
const answer = <A>(use: () => A): Promise<A> =>
  Effect.runPromise(Effect.sync(use));

class TestDatabase implements NativeDatabase {
  readonly path: string;
  node: DatabaseSync | undefined;

  constructor(path: string) {
    this.path = path;
  }

  initAsync(): Promise<void> {
    return answer(() => {
      this.node = new DatabaseSync(this.path);
    });
  }

  closeAsync(): Promise<void> {
    return answer(() => this.node?.close());
  }

  execAsync(sql: string): Promise<void> {
    return answer(() => this.node?.exec(sql));
  }

  prepareAsync(statement: NativeStatement, sql: string): Promise<void> {
    return answer(() => {
      const prepared = this.node?.prepare(sql);
      prepared?.setReturnArrays(true);
      (statement as TestStatement).node = prepared;
    });
  }
}

class TestStatement implements NativeStatement {
  node: StatementSync | undefined;
  others: readonly (readonly Value[])[] = [];

  runAsync(
    _: NativeDatabase,
    values: Readonly<Record<string, Value>>
  ): Promise<{ readonly firstRowValues: readonly Value[] | null }> {
    return answer(() => {
      // Arrays, since `setReturnArrays`: the type does not say so.
      const rows = (this.node?.all(...Rec.values(values)) ??
        []) as unknown as readonly (readonly Value[])[];
      this.others = Arr.drop(rows, 1);

      return { firstRowValues: rows[0] ?? null };
    });
  }

  getColumnNamesAsync(): Promise<readonly string[]> {
    return answer(() =>
      Arr.map(this.node?.columns() ?? [], ({ name }) => name)
    );
  }

  getAllAsync(): Promise<readonly (readonly Value[])[]> {
    return answer(() => this.others);
  }

  finalizeAsync(): Promise<void> {
    return answer(() => {
      this.node = undefined;
    });
  }
}

/** What Expo's module would be, with its databases in `directory`. */
export const expoSqlite = (directory: string): ExpoSqlite => ({
  defaultDatabaseDirectory: directory,
  ensureDatabasePathExistsAsync: () => Promise.resolve(),
  NativeDatabase: TestDatabase,
  NativeStatement: TestStatement,
});

interface ExpoHost {
  expo?: { readonly modules: object };
}

const host = globalThis as ExpoHost;

/** Keeps its databases in `directory`, which is there already. */
export const layerTest = (directory: string): Layer.Layer<Sqlite> =>
  Layer.provideMerge(
    layer,
    Layer.effectDiscard(
      Effect.acquireRelease(
        Effect.sync(() => {
          const before = host.expo;
          host.expo = {
            // The other modules a test put there stay.
            modules: Object.assign(Object.create(before?.modules ?? null), {
              ExpoSQLite: expoSqlite(directory),
            }) as object,
          };

          return before;
        }),
        (before) =>
          Effect.sync(() => {
            if (before === undefined) {
              delete host.expo;
            } else {
              host.expo = before;
            }
          })
      )
    )
  );
