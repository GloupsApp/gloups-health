import { BunHttpServer } from "@effect/platform-bun";
import { PgClient } from "@effect/sql-pg";
import { ConfigProvider, Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import { AppApi } from "../api/Definitions/AppApi";
import { accessTokenLive } from "../api/Layers/AccessTokenLive";
import { FavoritesApiLive } from "../api/Layers/FavoritesApiLive";
import { JsonRequestsLive } from "../api/Layers/JsonRequestsLive";
import { AccountsLive } from "../persistence/Layers/AccountsLive";
import { FavoritesRepositoryLive } from "../persistence/Layers/FavoritesRepositoryLive";
import { postgresLive } from "../persistence/Layers/PostgresLive";
import { serverConfig } from "./config";

const HealthApiLive = HttpApiBuilder.group(AppApi, "health", (handlers) =>
  handlers.handle("check", () => Effect.succeed({ status: "ok" }))
);

export function serverLayer(provider = ConfigProvider.fromEnv()) {
  return Layer.unwrap(
    Effect.gen(function* () {
      const config = yield* serverConfig.parse(provider);

      const middleware = Layer.merge(
        JsonRequestsLive,
        accessTokenLive(config.jwtSecret).pipe(Layer.provide(AccountsLive))
      );

      const routes = HttpApiBuilder.layer(AppApi).pipe(
        Layer.provide(Layer.merge(FavoritesApiLive, HealthApiLive)),
        Layer.provide(Layer.merge(middleware, FavoritesRepositoryLive))
      );

      const http = HttpRouter.serve(routes, { disableLogger: true }).pipe(
        Layer.provideMerge(
          BunHttpServer.layer({ hostname: config.hostname, port: config.port })
        )
      );

      return Layer.unwrap(
        Effect.gen(function* () {
          const sql = yield* PgClient.PgClient;
          yield* sql`SELECT "id" FROM "Favorite" LIMIT 0`;

          return http;
        })
      ).pipe(Layer.provideMerge(postgresLive(config.databaseUrl)));
    })
  );
}
