import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { FavoritesApi } from "./FavoritesApi";

const HealthApi = HttpApiGroup.make("health").add(
  HttpApiEndpoint.get("check", "/health", {
    success: Schema.Struct({ status: Schema.Literal("ok") }),
  })
);

export const AppApi = HttpApi.make("GloupsServerV2").add(
  HealthApi,
  FavoritesApi
);
