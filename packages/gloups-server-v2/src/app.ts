import { BunHttpServer } from "@effect/platform-bun";
import { PgClient } from "@effect/sql-pg";
import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import { AppApi } from "../api/Definitions/AppApi";
import { accessTokenLive } from "../api/Layers/AccessTokenLive";
import { FavoritesApiLive } from "../api/Layers/FavoritesApiLive";
import { JsonRequestsLive } from "../api/Layers/JsonRequestsLive";
import { AccountsLive } from "../persistence/Layers/AccountsLive";
import { FavoritesRepositoryLive } from "../persistence/Layers/FavoritesRepositoryLive";
import { PgClientLive } from "../persistence/Layers/PgClientLive";
import { serverConfig } from "./config";

const HealthApiLive = HttpApiBuilder.group(AppApi, "health", (handlers) =>
  handlers.handle("check", () => Effect.succeed({ status: "ok" }))
);

export const ServerLive = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* serverConfig;
    const sql = yield* PgClient.PgClient;
    yield* sql`SELECT "id" FROM "Favorite" LIMIT 0`;

    const middleware = Layer.merge(
      JsonRequestsLive,
      accessTokenLive(config.jwtSecret).pipe(Layer.provide(AccountsLive))
    );

    const routes = HttpApiBuilder.layer(AppApi).pipe(
      Layer.provide(Layer.merge(FavoritesApiLive, HealthApiLive)),
      Layer.provide(Layer.merge(middleware, FavoritesRepositoryLive))
    );

    return HttpRouter.serve(routes, { disableLogger: true }).pipe(
      Layer.provideMerge(
        BunHttpServer.layer({ hostname: config.hostname, port: config.port })
      )
    );
  })
).pipe(Layer.provideMerge(PgClientLive));
