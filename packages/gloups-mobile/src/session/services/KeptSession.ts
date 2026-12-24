import { PersonId } from "@gloups/domain/Person.id";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

import type { NativeError } from "#native/services/Module";
import { SecureStore } from "#native/services/SecureStore";

/** Who is signed in on this phone. */
export const PhoneSession = Schema.Struct({
  person: PersonId,
  /** The address signed in with, shown in the settings. */
  email: Schema.String,
  /** The signed token, sent as a bearer. */
  token: Schema.Redacted(Schema.String),
});
export type PhoneSession = typeof PhoneSession.Type;

const KEY = "gloups.session";

/** What the sign-in of the first builds kept, so no old token stays behind. */
const EARLIER_KEYS = [
  "gloups.installationId",
  "gloups.accessToken",
  "gloups.refreshToken",
];

/** As every build has kept it, so an update signs nobody out. */
const Stored = Schema.fromJsonString(
  Schema.Struct({
    email: Schema.String.pipe(
      Schema.withDecodingDefaultKey(Effect.succeed(""))
    ),
    token: Schema.String,
    userId: PersonId,
  })
);

/** The session in the phone's keychain. */
export class KeptSession extends Context.Service<
  KeptSession,
  {
    /** Null when nobody is signed in. It fails while the phone is locked. */
    readonly read: Effect.Effect<PhoneSession | null, NativeError>;
    readonly write: (session: PhoneSession) => Effect.Effect<void, NativeError>;
    readonly forget: Effect.Effect<void, NativeError>;
  }
>()("@gloups/mobile/session/services/KeptSession") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const store = yield* SecureStore;

      return KeptSession.of({
        read: Effect.gen(function* () {
          const stored = yield* store.get(KEY);

          return yield* Schema.decodeEffect(Stored)(stored ?? "").pipe(
            Effect.map(({ email, token, userId }) => ({
              email,
              person: userId,
              token: Redacted.make(token),
            })),
            // Damaged, it opens nothing: signing in again does.
            Effect.orElseSucceed(() => null)
          );
        }),
        write: ({ email, person, token }) =>
          Schema.encodeEffect(Stored)({
            email,
            token: Redacted.value(token),
            userId: person,
          }).pipe(
            Effect.orDie,
            Effect.flatMap((json) => store.set(KEY, json))
          ),
        forget: Effect.forEach([KEY, ...EARLIER_KEYS], store.remove, {
          concurrency: "unbounded",
          discard: true,
        }),
      });
    })
  );
}
