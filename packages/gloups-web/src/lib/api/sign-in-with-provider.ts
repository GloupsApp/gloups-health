import { Effect, Schema } from "effect";
import { Command } from "effect/ui";

import { AppRoute } from "../../routes";
import { authClient } from "../auth-client";
import { ActionOutcome, SocialProviderSchema, callAuth } from "./shared";

/**
 * Where Google or Apple send the person back: the page they left when an
 * assistant's connection is under way, so its signed query comes back too, and
 * the connected assistants otherwise.
 */
export const providerCallback = (
  fromAgent: boolean,
  location: { readonly href: string; readonly origin: string }
) =>
  fromAgent
    ? location.href
    : new URL(AppRoute.Agents.href(), location.origin).href;

/** Leaves for Google or Apple, which send the person back here signed in. */
export class SignInWithProvider extends Command.Service<SignInWithProvider>()(
  "gloups/SignInWithProvider",
  {
    args: {
      /** An assistant's connection is under way: come back to it, with its query. */
      fromAgent: Schema.Boolean,
      provider: SocialProviderSchema,
    },
    success: ActionOutcome,
  }
) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ fromAgent, provider }) =>
      callAuth(() =>
        authClient.signIn.social({
          callbackURL: providerCallback(fromAgent, globalThis.location),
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
