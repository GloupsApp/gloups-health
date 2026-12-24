// Better Auth's endpoints, which no typed client of ours covers.
import { PersonId } from "@gloups/domain/Person.id";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Headers from "effect/http/Headers";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import type { PhoneSession } from "./KeptSession.ts";

/** Why a sign-in did not happen, as the page words it. */
export const SignInTrouble = Schema.Literals([
  "wrong_password",
  "address_taken",
  "address_invalid",
  "password_too_short",
  "password_too_long",
  "other_sign_in",
  "too_many_tries",
  "refused",
  "network",
]);
export type SignInTrouble = typeof SignInTrouble.Type;

export class SignInRefused extends Schema.TaggedError<
  SignInRefused,
  { readonly brand: unique symbol }
>()("SignInRefused", { trouble: SignInTrouble }) {}

/** Better Auth's codes. Any other is a plain refusal. */
const TROUBLES = new Map<string, SignInTrouble>([
  ["INVALID_EMAIL_OR_PASSWORD", "wrong_password"],
  ["USER_ALREADY_EXISTS", "address_taken"],
  ["USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL", "address_taken"],
  ["INVALID_EMAIL", "address_invalid"],
  ["PASSWORD_TOO_SHORT", "password_too_short"],
  ["PASSWORD_TOO_LONG", "password_too_long"],
  // The address belongs to an account opened another way, which Apple or Google
  // cannot vouch for.
  ["OAUTH_LINK_ERROR", "other_sign_in"],
]);

const Refusal = Schema.Struct({ code: Schema.String });
const Welcomed = Schema.Struct({
  user: Schema.Struct({ email: Schema.String, id: PersonId }),
});
const Account = Schema.Struct({
  user: Schema.Struct({ createdAt: Schema.DateTimeUtcFromString }),
});

export interface Credentials {
  readonly email: string;
  readonly password: Redacted.Redacted;
}

/** What Apple's or Google's own sheet gave, for the server to check. */
export interface ProviderToken {
  readonly provider: "apple" | "google";
  readonly token: string;
  /** Apple signed its hash into the token. */
  readonly nonce?: string | undefined;
}

type Opened = Effect.Effect<PhoneSession, SignInRefused>;

const PATIENCE = "30 seconds";

const troubleOf = (response: HttpClientResponse.HttpClientResponse) =>
  response.status === 429
    ? Effect.succeed("too_many_tries" as const)
    : HttpClientResponse.schemaBodyJson(Refusal)(response).pipe(
        Effect.map(({ code }) => TROUBLES.get(code) ?? "refused"),
        Effect.orElseSucceed(() => "refused" as const)
      );

const refuse = (trouble: SignInTrouble) =>
  Effect.fail(SignInRefused.make({ trouble }));

/** The session a successful sign-in answers with. */
const opened = Effect.fnUntraced(function* (
  response: HttpClientResponse.HttpClientResponse
) {
  if (response.status !== 200) {
    return yield* response.pipe(troubleOf, Effect.flatMap(refuse));
  }

  // The body holds a token too, but without the signature the server asks for.
  const token = Headers.get(response.headers, "set-auth-token");
  const { user } = yield* HttpClientResponse.schemaBodyJson(Welcomed)(
    response
  ).pipe(Effect.catch(() => refuse("refused")));

  return Option.isNone(token)
    ? yield* refuse("refused")
    : {
        email: user.email,
        person: user.id,
        token: Redacted.make(token.value),
      };
});

const sent = ({ email, password }: Credentials) => ({
  email: Str.trim(email),
  password: Redacted.value(password),
});

/** Opens and ends sessions on the server. */
export class SignInServer extends Context.Service<
  SignInServer,
  {
    readonly signUp: (credentials: Credentials) => Opened;
    readonly signIn: (credentials: Credentials) => Opened;
    readonly signInWith: (token: ProviderToken) => Opened;
    /**
     * Ends the session there. It never fails: with no network, the server's
     * copy expires by itself.
     */
    readonly signOut: (token: Redacted.Redacted) => Effect.Effect<void>;
    /** When the account was made, in milliseconds. */
    readonly createdAt: (
      token: Redacted.Redacted
    ) => Effect.Effect<number, SignInRefused>;
  }
>()("@gloups/mobile/session/services/SignInServer") {
  static readonly layer = ({
    origin,
  }: {
    /** `https://api.gloups.app`, with no path. */
    readonly origin: string;
  }) =>
    Layer.effect(
      this,
      Effect.gen(function* () {
        const client = (yield* HttpClient.HttpClient).pipe(
          HttpClient.mapRequest(
            HttpClientRequest.prependUrl(`${origin}/api/auth`)
          )
        );
        const ask = <A, E, R>(
          request: HttpClientRequest.HttpClientRequest,
          read: (
            response: HttpClientResponse.HttpClientResponse
          ) => Effect.Effect<A, E, R>
        ) =>
          client.execute(request).pipe(
            Effect.catch(() => refuse("network")),
            Effect.flatMap(read),
            Effect.timeoutOrElse({
              duration: PATIENCE,
              orElse: () => refuse("network"),
            })
          );
        const enter = (path: string, body: unknown) =>
          ask(
            HttpClientRequest.bodyJsonUnsafe(
              HttpClientRequest.post(path),
              body
            ),
            opened
          );
        return SignInServer.of({
          // The address is kept, and nothing else: no name is asked for.
          signUp: (credentials) =>
            enter("/sign-up/email", { ...sent(credentials), name: "" }),
          signIn: (credentials) => enter("/sign-in/email", sent(credentials)),
          signInWith: ({ provider, ...idToken }) =>
            enter("/sign-in/social", { idToken, provider }),
          signOut: (token) =>
            HttpClientRequest.post("/sign-out").pipe(
              HttpClientRequest.bodyJsonUnsafe({}),
              HttpClientRequest.bearerToken(token),
              client.execute,
              Effect.timeout("5 seconds"),
              Effect.ignore
            ),
          createdAt: (token) =>
            ask(
              HttpClientRequest.bearerToken(
                HttpClientRequest.get("/get-session"),
                token
              ),
              HttpClientResponse.schemaBodyJson(Account)
            ).pipe(
              Effect.map(({ user }) => DateTime.toEpochMillis(user.createdAt)),
              Effect.catch(() => refuse("refused"))
            ),
        });
      })
    );
}
