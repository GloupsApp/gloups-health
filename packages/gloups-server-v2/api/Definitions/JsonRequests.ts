import { HttpApiMiddleware } from "effect/http-api";

import { BadRequest, PayloadTooLarge, UnsupportedEncoding } from "./ApiErrors";

export class JsonRequests extends HttpApiMiddleware.Service<JsonRequests>()(
  "gloups-v2/JsonRequests",
  {
    error: [BadRequest, PayloadTooLarge, UnsupportedEncoding],
  }
) {}
