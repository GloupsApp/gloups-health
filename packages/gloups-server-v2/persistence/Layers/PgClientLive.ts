import { PgClient } from "@effect/sql-pg";
import { Config, Redacted, Schema } from "effect";

const databaseUrl = Config.schema(
  Schema.URL.check(
    Schema.makeFilter(
      (url) =>
        url.searchParams
          .getAll("schema")
          .every((schema) => schema === "public"),
      { message: "DATABASE_URL must use the public schema" }
    )
  ),
  "DATABASE_URL"
).pipe(
  Config.map((url) => {
    if (!url.searchParams.has("sslmode")) {
      url.searchParams.set("sslmode", "prefer");
    }
    return Redacted.make(url.href);
  })
);

export const PgClientLive = PgClient.layerConfig({
  startupParameters: Config.succeed({ search_path: "public", timezone: "UTC" }),
  url: databaseUrl,
});
