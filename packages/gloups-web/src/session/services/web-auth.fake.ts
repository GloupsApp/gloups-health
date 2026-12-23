import { Effect, Layer, Stream } from "effect";

import { WebAuth } from "./web-auth.ts";

/** Sign-in that says yes to everything, but for what a test replaces. */
export const webAuthFake = (replaced: Partial<WebAuth["Service"]> = {}) =>
  Layer.succeed(WebAuth, {
    answer: () => Effect.void,
    cameBack: Stream.never,
    client: () =>
      Effect.succeed({
        client_name: "Synthetic assistant",
        client_uri: "https://assistant.example/about",
      }),
    continueWith: () => Effect.succeed({ leaving: true }),
    createAccount: () => Effect.succeed({ leaving: false }),
    signIn: () => Effect.succeed({ leaving: false }),
    signOut: Effect.void,
    ...replaced,
  });
