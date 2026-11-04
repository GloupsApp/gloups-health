import { Context } from "effect";
import { HttpApiMiddleware, HttpApiSecurity } from "effect/http-api";

import type { UserId } from "../../core/auth/UserId";
import { InternalServerError, Unauthorized } from "./ApiErrors";

export class CurrentUser extends Context.Service<CurrentUser, UserId>()(
  "gloups-v2/CurrentUser"
) {}

export class AccessToken extends HttpApiMiddleware.Service<
  AccessToken,
  { provides: CurrentUser }
>()("gloups-v2/AccessToken", {
  error: [Unauthorized, InternalServerError],
  security: { bearer: HttpApiSecurity.bearer },
}) {}
