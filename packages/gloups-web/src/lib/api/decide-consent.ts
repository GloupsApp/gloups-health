import { Effect, Schema } from "effect";
import { Command } from "effect/ui";

import { authClient } from "../auth-client";
import { ActionOutcome, callAuth } from "./shared";

/** Answers the agent. The API sends the browser back to it either way. */
export class DecideConsent extends Command.Service<DecideConsent>()(
  "gloups/DecideConsent",
  {
    args: {
      accept: Schema.Boolean,
      scope: Schema.NullOr(Schema.String),
    },
    success: ActionOutcome,
  }
) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ accept, scope }) =>
      callAuth(() =>
        authClient.$fetch<{ redirect: boolean; url: string }>(
          "/oauth2/consent",
          {
            body: scope === null ? { accept } : { accept, scope },
            method: "POST",
          }
        )
      ).pipe(
        Effect.match({
          onFailure: (error) => ActionOutcome.Failed({ code: error.code }),
          onSuccess: () => ActionOutcome.Succeeded(),
        })
      )
    )
  );
}
