import { EdgeApi } from "@gloups/contracts";
import { Context, Layer } from "effect";
import { HttpApiClient } from "effect/http-api";

/** The API's endpoints, on this site's own origin. */
export class AccountClient extends Context.Service<
  AccountClient,
  HttpApiClient.ForApi<typeof EdgeApi>
>()("@gloups/web/agents/services/account-client/AccountClient") {}

export const AccountClientLive = Layer.effect(
  AccountClient,
  EdgeApi.pipe(HttpApiClient.make)
);
