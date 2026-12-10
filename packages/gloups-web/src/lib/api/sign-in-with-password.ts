import { Effect, Redacted, Schema } from "effect";
import { Command } from "effect/ui";

import { authClient } from "../auth-client";
import { ActionOutcome, callAuth, CredentialsMode } from "./shared";

/** Signs in with email/password or creates an account. Keeps the password Redacted in args. */
export class SignInWithPassword extends Command.Service<SignInWithPassword>()(
  "gloups/SignInWithPassword",
  {
    args: {
      email: Schema.String,
      mode: CredentialsMode,
      password: Schema.Redacted(Schema.String),
    },
    success: ActionOutcome,
  }
) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ email, mode, password }) =>
      callAuth(() =>
        mode === "create"
          ? authClient.signUp.email({
              email,
              name: "",
              password: Redacted.value(password),
            })
          : authClient.signIn.email({
              email,
              password: Redacted.value(password),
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
