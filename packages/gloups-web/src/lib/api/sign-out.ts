import { Effect } from "effect";
import { Command } from "effect/ui";

import { authClient } from "../auth-client";
import { ActionOutcome, AgentsTag, callAuth } from "./shared";

/** Signs the web out. The app's own session is untouched. */
export class SignOut extends Command.Service<SignOut>()("gloups/SignOut", {
  invalidates: () => [AgentsTag],
  success: ActionOutcome,
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(() =>
      callAuth(() => authClient.signOut()).pipe(
        Effect.match({
          onFailure: (error) => ActionOutcome.Failed({ code: error.code }),
          onSuccess: () => ActionOutcome.Succeeded(),
        })
      )
    )
  );
}
