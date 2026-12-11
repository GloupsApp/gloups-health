import { agentScopeSchema } from "@gloups/contracts";
import { Effect, Function, Layer, Schema } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";
import { Query, UiSchema } from "effect/ui";

import { API_URL } from "../config";
import { authRefused } from "../messages";

/** Where an agent says it lives, shown as a host so a look-alike name cannot hide it. */
export const hostOf = (uri: string | null | undefined) => {
  if (uri === null || uri === undefined) {
    return null;
  }

  try {
    return new URL(uri).host;
  } catch {
    return null;
  }
};

/** Queries run in the browser only: the server render has no session to send. */
export const isBrowser = () => typeof window !== "undefined";

interface BetterAuthResult<A> {
  readonly data: A | null;
  readonly error: {
    readonly code?: string | undefined;
    readonly status?: number | undefined;
  } | null;
}

export const callAuth = <A>(run: () => Promise<BetterAuthResult<A>>) =>
  Effect.tryPromise({
    catch: () => authRefused("NETWORK"),
    try: run,
  }).pipe(
    Effect.flatMap((result) => {
      if (result.error === null) {
        return Effect.succeed(result.data);
      }

      return Effect.fail(
        authRefused(result.error.code ?? `HTTP_${result.error.status ?? 0}`)
      );
    })
  );

/** Result message shared by commands that either succeed or return a refusal code. */
export const ActionOutcome = UiSchema.TaggedEnum({
  Failed: { code: Schema.String },
  Succeeded: {},
});

export const CredentialsMode = Schema.Literals(["sign-in", "create"]);

export const SocialProviderSchema = Schema.Literals(["google", "apple"]);

export const PublicClientSchema = Schema.Struct({
  client_id: Schema.String,
  client_name: Schema.optional(Schema.String),
  client_uri: Schema.optional(Schema.String),
  logo_uri: Schema.optional(Schema.String),
  policy_uri: Schema.optional(Schema.String),
  tos_uri: Schema.optional(Schema.String),
});

export type PublicClient = typeof PublicClientSchema.Type;

export const ConnectedAgentSchema = Schema.Struct({
  clientId: Schema.String,
  connectedAt: Schema.String,
  icon: Schema.NullOr(Schema.String),
  name: Schema.String,
  scopes: Schema.Array(agentScopeSchema),
  uri: Schema.NullOr(Schema.String),
});

export type ConnectedAgent = typeof ConnectedAgentSchema.Type;

export const ConnectedAgentsResponseSchema = Schema.Struct({
  agents: Schema.Array(ConnectedAgentSchema),
});

export const AgentsTag = Query.Tag("gloups/agents");

const send = (method: "GET" | "DELETE", path: string) =>
  HttpClient.execute(HttpClientRequest.make(method)(`${API_URL}${path}`)).pipe(
    Effect.mapError(() => authRefused("NETWORK")),
    Effect.flatMap((response) => {
      if (response.status === 401) {
        return Effect.fail(authRefused("SIGNED_OUT"));
      }

      return response.status >= 200 && response.status < 300
        ? Effect.succeed(response)
        : Effect.fail(authRefused(`HTTP_${response.status}`));
    })
  );

/** Sends a credentialed request to the API without trace propagation headers. */
export const sendApi: {
  (path: string): (method: "GET" | "DELETE") => ReturnType<typeof send>;
  (method: "GET" | "DELETE", path: string): ReturnType<typeof send>;
} = Function.dual(2, send);

/** HTTP client layer for browser calls to the API with session cookies and no cross-origin trace headers. */
export const WebApiHttpLayer = FetchHttpClient.layer.pipe(
  Layer.provide(
    Layer.mergeAll(
      Layer.succeed(FetchHttpClient.RequestInit, { credentials: "include" }),
      Layer.succeed(HttpClient.TracerPropagationEnabled, false)
    )
  )
);
