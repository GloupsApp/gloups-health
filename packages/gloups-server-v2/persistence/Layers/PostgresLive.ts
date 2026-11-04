import { PgClient } from "@effect/sql-pg";
import { Data, Effect, Layer, Redacted } from "effect";

export class DatabaseUrlError extends Data.TaggedError("DatabaseUrlError")<{
  readonly message: string;
}> {}

export function postgresLive(url: Redacted.Redacted<string>) {
  return Layer.unwrap(
    Effect.gen(function* () {
      const parsed = yield* Effect.try({
        catch: () =>
          new DatabaseUrlError({
            message: "DATABASE_URL must be a valid PostgreSQL URL",
          }),
        try: () => new URL(Redacted.value(url)),
      });

      if (
        parsed.protocol !== "postgres:" &&
        parsed.protocol !== "postgresql:"
      ) {
        return yield* new DatabaseUrlError({
          message: "DATABASE_URL must be a valid PostgreSQL URL",
        });
      }

      if (
        parsed.searchParams
          .getAll("schema")
          .some((schema) => schema !== "public")
      ) {
        return yield* new DatabaseUrlError({
          message: "DATABASE_URL must use the public schema",
        });
      }

      if (!parsed.searchParams.has("sslmode")) {
        parsed.searchParams.set("sslmode", "prefer");
      }

      return PgClient.layer({
        startupParameters: { search_path: "public", timezone: "UTC" },
        url: Redacted.make(parsed.href),
      });
    })
  );
}
