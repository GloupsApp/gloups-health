import { Effect, Schema } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { Query } from "effect/ui";

import { AuthRefusedSchema } from "../messages";
import {
  AgentsTag,
  ConnectedAgentSchema,
  ConnectedAgentsResponseSchema,
  sendApi,
} from "./shared";

/** The assistants this person let in. Refreshed automatically after each disconnection. */
export class GetConnectedAgents extends Query.Service<GetConnectedAgents>()(
  "gloups/GetConnectedAgents",
  {
    error: AuthRefusedSchema,
    staleTime: "10 seconds",
    success: Schema.Array(ConnectedAgentSchema),
    tags: [AgentsTag],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* makeGetConnectedAgents() {
      const http = yield* HttpClient.HttpClient;

      return () =>
        sendApi("GET", "/me/agents").pipe(
          Effect.flatMap((response) =>
            HttpClientResponse.schemaBodyJson(ConnectedAgentsResponseSchema)(
              response
            ).pipe(Effect.orDie)
          ),
          Effect.map(({ agents }) => agents),
          Effect.provideService(HttpClient.HttpClient, http)
        );
    })
  );
}
