import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import {
  Favorite,
  FavoriteId,
  FoodSuggestion,
  PinFavorite,
  RetouchFavorite,
} from "../../core/favorites/Favorite";
import { AccessToken } from "./AccessToken";
import { NotFound } from "./ApiErrors";
import { JsonRequests } from "./JsonRequests";

const params = { id: FavoriteId };

export const FavoritesApi = HttpApiGroup.make("favorites")
  .add(
    HttpApiEndpoint.get("list", "/favorites", {
      success: Schema.Array(Favorite),
    }),
    HttpApiEndpoint.post("pin", "/favorites", {
      error: NotFound,
      payload: PinFavorite,
      success: Favorite.pipe(HttpApiSchema.status(201)),
    }),
    HttpApiEndpoint.patch("retouch", "/favorites/:id", {
      error: NotFound,
      params,
      payload: RetouchFavorite,
      success: Favorite,
    }),
    HttpApiEndpoint.post("used", "/favorites/:id/used", {
      error: NotFound,
      params,
      success: HttpApiSchema.NoContent,
    }),
    HttpApiEndpoint.delete("unpin", "/favorites/:id", {
      error: NotFound,
      params,
      success: HttpApiSchema.NoContent,
    }),
    HttpApiEndpoint.get("foods", "/foods", {
      query: { q: Schema.optional(Schema.Array(Schema.String)) },
      success: Schema.Array(FoodSuggestion),
    })
  )
  .middleware(JsonRequests)
  .middleware(AccessToken);
