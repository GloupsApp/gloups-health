import { Effect } from "effect";
import { Command } from "effect/ui";

import { authClient } from "../auth-client";
import { ActionOutcome, SocialProviderSchema, callAuth } from "./shared";

/** Leaves for Google or Apple, which send the person back here signed in. */
export class SignInWithProvider extends Command.Service<SignInWithProvider>()(
  "gloups/SignInWithProvider",
  {
    args: {
      provider: SocialProviderSchema,
    },
    success: ActionOutcome,
  }
) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ provider }) =>
      callAuth(() =>
        authClient.signIn.social({
          callbackURL: globalThis.location.href,
          provider,
        })
      ).pipe(
        Effect.match({
          onFailure: (error) => ActionOutcome.Failed({ code: error.code }),
          onSuccess: () => ActionOutcome.Succeeded(),
        })
      )
    )
  );
}
