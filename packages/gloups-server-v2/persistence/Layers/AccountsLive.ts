import { PgClient } from "@effect/sql-pg";
import { Effect, Layer } from "effect";

import { PersistenceError } from "../Errors/PersistenceError";
import { Accounts } from "../Services/Accounts";

export const AccountsLive = Layer.effect(
  Accounts,
  Effect.gen(function* AccountsLive() {
    const sql = yield* PgClient.PgClient;

    return Accounts.of({
      exists: (id) =>
        sql`SELECT "id" FROM "User" WHERE "id" = ${id}`.pipe(
          Effect.map((rows) => rows.length > 0),
          Effect.mapError((cause) => new PersistenceError({ cause }))
        ),
    });
  })
);
