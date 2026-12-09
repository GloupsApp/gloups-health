import { Effect, Schema } from "effect";
import { HttpClient } from "effect/http";
import { Command } from "effect/ui";

import { ActionOutcome, AgentsTag, sendApi } from "./shared";

/** Ends one assistant's access at once and invalidates the connected agents query. */
export class DisconnectAgent extends Command.Service<DisconnectAgent>()(
  "gloups/DisconnectAgent",
  {
    args: { clientId: Schema.String },
    invalidates: () => [AgentsTag],
    mode: "queue",
    success: ActionOutcome,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* makeDisconnectAgent() {
      const http = yield* HttpClient.HttpClient;

      return ({ clientId }) =>
        sendApi("DELETE", `/me/agents/${encodeURIComponent(clientId)}`).pipe(
          Effect.provideService(HttpClient.HttpClient, http),
          Effect.match({
            onFailure: (error) => ActionOutcome.Failed({ code: error.code }),
            onSuccess: () => ActionOutcome.Succeeded(),
          })
        );
    })
  );
}
