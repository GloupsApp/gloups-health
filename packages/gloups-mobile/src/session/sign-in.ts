import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as UiSchema from "effect/ui/UiSchema";

import { SignInSheets } from "#native/services/SignInSheets";

import { PhoneSession } from "./services/KeptSession.ts";
import { overServices } from "./services/over-services.ts";
import {
  SignInRefused,
  SignInServer,
  SignInTrouble,
} from "./services/SignInServer.ts";

/** How someone signs in. */
export const Way = UiSchema.TaggedEnum({
  Apple: {},
  Google: {},
  Email: {
    email: Schema.String,
    password: Schema.Redacted(Schema.String),
    /** Makes the account. */
    isNew: Schema.Boolean,
  },
});
export type Way = typeof Way.Type;

export const SignInAnswer = UiSchema.TaggedEnum({
  Opened: { session: PhoneSession },
  /** They closed the sheet: there is nothing to tell them. */
  Cancelled: {},
  Refused: { trouble: SignInTrouble },
});

const signIn = Effect.fn("signIn")(function* (way: Way) {
  const server = yield* SignInServer;
  const sheets = yield* SignInSheets;

  return yield* Way.match(way, {
    Apple: () =>
      sheets.apple.pipe(
        Effect.flatMap((given) =>
          server.signInWith({ ...given, provider: "apple" })
        )
      ),
    Email: ({ isNew, ...credentials }) =>
      isNew ? server.signUp(credentials) : server.signIn(credentials),
    Google: () =>
      sheets.google.pipe(
        Effect.flatMap((token) =>
          server.signInWith({ provider: "google", token })
        )
      ),
  });
});

export class SignIn extends Command.Service<SignIn>()("session/SignIn", {
  args: { way: Way },
  success: SignInAnswer,
}) {
  static readonly layer = this.toLayer(
    overServices(({ way }: { readonly way: Way }) =>
      signIn(way).pipe(
        Effect.map((session) => SignInAnswer.Opened({ session })),
        // A sheet that failed has nothing more to say than a refusal.
        Effect.catchTag("NativeError", () =>
          Effect.fail(SignInRefused.make({ trouble: "refused" }))
        ),
        Effect.catchTags({
          SignInCancelled: () => Effect.succeed(SignInAnswer.Cancelled()),
          SignInRefused: ({ trouble }) =>
            Effect.succeed(SignInAnswer.Refused({ trouble })),
        })
      )
    )
  );
}

/** Whether Apple's sheet can be offered. */
export class AppleOffered extends Command.Service<AppleOffered>()(
  "session/AppleOffered",
  { success: Schema.Boolean }
) {
  static readonly layer = this.toLayer(
    Effect.map(
      SignInSheets,
      ({ appleAvailable }) =>
        () =>
          appleAvailable
    )
  );
}

export const layer = Layer.merge(SignIn.layer, AppleOffered.layer);
