import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { createAuthClient } from "better-auth/client";
import {
  Context,
  Effect,
  Function,
  Layer,
  Redacted,
  Schema,
  Stream,
} from "effect";

import { Refused } from "#domain/session/refusal";

export const SocialProvider = Schema.Literals(["google", "apple"]);
export type SocialProvider = typeof SocialProvider.Type;

/** What an agent says about itself, shown before anyone lets it in. */
export const PublicClient = Schema.Struct({
  client_name: Schema.optional(Schema.String),
  client_uri: Schema.optional(Schema.String),
});

export interface Credentials {
  readonly email: string;
  readonly password: Redacted.Redacted<string>;
}

/** Whether the API sent the browser on: to a provider, to consent, or back to an agent. */
export interface SignedIn {
  readonly leaving: boolean;
}

/** Where the person is: the page's address and its origin. */
interface PageLocation {
  readonly href: string;
  readonly origin: string;
}

/**
 * Where Google or Apple send the person back: this same page when an agent's
 * connection is under way, because its signed query has to come back exactly
 * as it was sent, and the connected assistants otherwise.
 */
export const returnAddress: {
  (location: PageLocation): (fromAgent: boolean) => string;
  (fromAgent: boolean, location: PageLocation): string;
} = Function.dual(2, (fromAgent: boolean, location: PageLocation): string =>
  fromAgent ? location.href : new URL("/agents", location.origin).href
);

interface Answer {
  readonly data: unknown;
  readonly error: {
    /** Better Auth's own code. Its OAuth provider puts one in `error` instead. */
    readonly code?: string | undefined;
    readonly error?: string | undefined;
    readonly status?: number | undefined;
  } | null;
}

/** Better Auth's client follows an answer of this shape by itself. */
const isRedirect = Schema.is(
  Schema.Struct({ redirect: Schema.Literal(true), url: Schema.String })
);

const call = (run: () => Promise<Answer>) =>
  Effect.tryPromise({
    catch: () => Refused.make({ code: "NETWORK" }),
    try: run,
  }).pipe(
    Effect.flatMap(({ data, error }) =>
      error === null
        ? Effect.succeed(data)
        : Effect.fail(
            Refused.make({
              code: error.code ?? error.error ?? `HTTP_${error.status ?? 0}`,
            })
          )
    )
  );

const signedIn = (data: unknown): SignedIn => ({ leaving: isRedirect(data) });

/**
 * Better Auth, on this site's own origin. On a page an agent sent the person
 * to, the plugin adds the signed query to every request, so the API can take
 * them back to the agent.
 */
export class WebAuth extends Context.Service<
  WebAuth,
  {
    readonly answer: (
      accept: boolean,
      scope: string | null
    ) => Effect.Effect<void, Refused>;
    /**
     * Fires when Back shows a page the browser had kept as it was when the
     * person left for an agent or a provider: nothing it waited for is coming.
     */
    readonly cameBack: Stream.Stream<void>;
    readonly client: (
      clientId: string
    ) => Effect.Effect<typeof PublicClient.Type, Refused>;
    readonly continueWith: (
      provider: SocialProvider,
      fromAgent: boolean
    ) => Effect.Effect<SignedIn, Refused>;
    readonly createAccount: (
      input: Credentials
    ) => Effect.Effect<SignedIn, Refused>;
    readonly signIn: (input: Credentials) => Effect.Effect<SignedIn, Refused>;
    readonly signOut: Effect.Effect<void, Refused>;
  }
>()("@gloups/web/session/services/web-auth/WebAuth") {
  static readonly cameBack = Stream.unwrap(
    this.useSync(({ cameBack }) => cameBack)
  );

  /** Over the API at `baseURL`, or at the page's own origin without one. */
  static readonly layerAt = (baseURL?: string) =>
    Layer.sync(WebAuth, () => {
      const auth = createAuthClient({
        baseURL,
        plugins: [oauthProviderClient()],
      });

      return WebAuth.of({
        answer: (accept, scope) =>
          call(() =>
            auth.$fetch("/oauth2/consent", {
              body: scope === null ? { accept } : { accept, scope },
              method: "POST",
            })
          ).pipe(Effect.asVoid),
        cameBack: Stream.suspend(() =>
          Stream.fromEventListener<PageTransitionEvent>(window, "pageshow")
        ).pipe(
          Stream.filter(({ persisted }) => persisted),
          Stream.as(undefined)
        ),
        client: (clientId) =>
          call(() =>
            auth.$fetch("/oauth2/public-client", {
              query: { client_id: clientId },
            })
          ).pipe(
            Effect.flatMap((data) =>
              Schema.decodeUnknownEffect(PublicClient)(data).pipe(
                Effect.mapError(() => Refused.make({ code: "UNKNOWN" }))
              )
            )
          ),
        continueWith: (provider, fromAgent) =>
          call(() =>
            auth.signIn.social({
              callbackURL: returnAddress(fromAgent, globalThis.location),
              provider,
            })
          ).pipe(Effect.map(signedIn)),
        createAccount: ({ email, password }) =>
          call(() =>
            auth.signUp.email({
              email,
              name: "",
              password: Redacted.value(password),
            })
          ).pipe(Effect.map(signedIn)),
        signIn: ({ email, password }) =>
          call(() =>
            auth.signIn.email({ email, password: Redacted.value(password) })
          ).pipe(Effect.map(signedIn)),
        signOut: call(() => auth.signOut()).pipe(Effect.asVoid),
      });
    });

  static readonly layer = WebAuth.layerAt();
}
