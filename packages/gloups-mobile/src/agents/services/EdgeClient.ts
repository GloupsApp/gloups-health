import { EdgeApi } from "@gloups/contracts";
import * as Context from "effect/Context";
import * as HttpApiClient from "effect/http-api/HttpApiClient";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as Layer from "effect/Layer";
import type * as Redacted from "effect/Redacted";

/** The API's endpoints beside the journal, under one session. */
export class EdgeClient extends Context.Service<
  EdgeClient,
  HttpApiClient.ForApi<typeof EdgeApi>
>()("@gloups/mobile/agents/services/EdgeClient") {
  static readonly layer = ({
    origin,
    token,
  }: {
    readonly origin: string;
    readonly token: Redacted.Redacted;
  }) =>
    Layer.effect(
      this,
      HttpApiClient.make(EdgeApi, {
        baseUrl: origin,
        transformClient: HttpClient.mapRequest(
          HttpClientRequest.bearerToken(token)
        ),
      })
    );
}
