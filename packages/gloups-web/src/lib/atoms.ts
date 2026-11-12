"use client";

import { agentScopeSchema } from "@gloups/contracts";
import { Data, Effect, Layer, Schema } from "effect";
import {
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
} from "effect/http";
import { Atom } from "effect/reactivity";

import { authClient } from "./auth-client";
import type { SocialProvider } from "./config";
import { API_URL } from "./config";

/** Why the API said no, as a code the page turns into words. */
export class AuthRefused extends Data.TaggedError("AuthRefused")<{
  readonly code: string;
}> {}

interface BetterAuthResult<A> {
  readonly data: A | null;
  readonly error: { readonly code?: string; readonly status?: number } | null;
}

const call = <A>(run: () => Promise<BetterAuthResult<A>>) =>
  Effect.tryPromise({
    catch: () => new AuthRefused({ code: "NETWORK" }),
    try: run,
  }).pipe(
    Effect.flatMap((result) => {
      if (result.error === null) {
        // SAFETY: Better Auth fills data whenever it leaves error empty.
        return Effect.succeed(result.data as A);
      }

      return Effect.fail(
        new AuthRefused({
          code: result.error.code ?? `HTTP_${result.error.status ?? 0}`,
        })
      );
    })
  );

export interface Credentials {
  readonly mode: "sign-in" | "create";
  readonly email: string;
  readonly password: string;
}

/**
 * Signs in with a password, or makes the account. When an agent sent the
 * person here, the API answers with where to go next and the page follows it.
 */
export const signInWithPassword = Atom.fn((credentials: Credentials) =>
  credentials.mode === "create"
    ? call(() =>
        authClient.signUp.email({
          email: credentials.email,
          name: "",
          password: credentials.password,
        })
      )
    : call(() =>
        authClient.signIn.email({
          email: credentials.email,
          password: credentials.password,
        })
      )
);

/** Leaves for Google or Apple, which send the person back here signed in. */
export const signInWithProvider = Atom.fn((provider: SocialProvider) =>
  call(() =>
    authClient.signIn.social({ callbackURL: window.location.href, provider })
  )
);

export interface PublicClient {
  readonly client_id: string;
  readonly client_name?: string;
  readonly client_uri?: string;
  readonly logo_uri?: string;
  readonly policy_uri?: string;
  readonly tos_uri?: string;
}

/** What an agent says about itself, shown before anyone lets it in. */
export const publicClient = Atom.family((clientId: string) =>
  Atom.make(
    call(() =>
      authClient.$fetch<PublicClient>("/oauth2/public-client", {
        method: "GET",
        query: { client_id: clientId },
      })
    )
  )
);

export interface Decision {
  readonly accept: boolean;
  readonly scope?: string;
}

/** Answers the agent. The API sends the browser back to it either way. */
export const decide = Atom.fn((decision: Decision) =>
  call(() =>
    authClient.$fetch<{ redirect: boolean; url: string }>("/oauth2/consent", {
      body:
        decision.scope === undefined
          ? { accept: decision.accept }
          : { accept: decision.accept, scope: decision.scope },
      method: "POST",
    })
  )
);

/**
 * The client for the API's own routes. It sends the web's session cookie and
 * leaves trace headers off, which the API does not allow across origins.
 */
const apiRuntime = Atom.runtime(
  Layer.mergeAll(
    FetchHttpClient.layer,
    Layer.succeed(FetchHttpClient.RequestInit, { credentials: "include" }),
    Layer.succeed(HttpClient.TracerPropagationEnabled, false)
  )
);

/** A call to the API's own routes, with the web's session cookie. */
const send = (method: "GET" | "DELETE", path: string) =>
  HttpClient.execute(HttpClientRequest.make(method)(`${API_URL}${path}`)).pipe(
    Effect.mapError(() => new AuthRefused({ code: "NETWORK" })),
    Effect.flatMap((response) => {
      if (response.status === 401) {
        return Effect.fail(new AuthRefused({ code: "SIGNED_OUT" }));
      }

      return response.status >= 200 && response.status < 300
        ? Effect.succeed(response)
        : Effect.fail(new AuthRefused({ code: `HTTP_${response.status}` }));
    })
  );

const connectedAgentSchema = Schema.Struct({
  clientId: Schema.String,
  connectedAt: Schema.String,
  icon: Schema.NullOr(Schema.String),
  name: Schema.String,
  scopes: Schema.Array(agentScopeSchema),
  uri: Schema.NullOr(Schema.String),
});

export type ConnectedAgent = typeof connectedAgentSchema.Type;

/** What the API answers on `/me/agents`. */
const connectedAgentsSchema = Schema.Struct({
  agents: Schema.Array(connectedAgentSchema),
});

/** The assistants this person let in. Refreshed after each disconnection. */
export const connectedAgents = apiRuntime.atom(
  send("GET", "/me/agents").pipe(
    Effect.flatMap((response) =>
      Effect.orDie(
        HttpClientResponse.schemaBodyJson(connectedAgentsSchema)(response)
      )
    ),
    Effect.map(({ agents }) => agents)
  )
);

/** Ends one assistant's access at once. */
export const disconnect = apiRuntime.fn((clientId: string) =>
  send("DELETE", `/me/agents/${encodeURIComponent(clientId)}`).pipe(
    Effect.asVoid
  )
);

/** Signs the web out. The app's own session is untouched. */
export const signOut = Atom.fn(() => call(() => authClient.signOut()));
