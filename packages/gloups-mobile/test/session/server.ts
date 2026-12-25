// A sign-in server that answers what a test says, and keeps what it was asked.
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientError from "effect/http/HttpClientError";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";

import { signInServerLive } from "../../src/session/services/SignInServer.ts";

export const ORIGIN = "https://api.example.test";

export interface Asked {
  readonly url: string;
  /** As it was sent. */
  readonly body: string | undefined;
  readonly authorization: string | undefined;
}

export interface Answering {
  /** Null while nobody answers. */
  answer: (() => Response) | null;
  readonly asked: Asked[];
}

export const answering = (
  answer: Answering["answer"] = () => Response.json({})
): Answering => ({ answer, asked: [] });

export const accepted = (
  account: { readonly id: string; readonly email: string } = {
    email: "ada@example.test",
    id: "ada",
  }
) =>
  Response.json(
    { token: "bare-token", user: account },
    { headers: { "set-auth-token": `${account.id}.signature` } }
  );

export const client = (server: Answering) =>
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request, url) =>
      Effect.suspend(() => {
        const { body, headers } = request;
        server.asked.push({
          authorization: headers["authorization"],
          body: Predicate.isTagged(body, "Uint8Array")
            ? new TextDecoder().decode(body.body)
            : undefined,
          url: url.href,
        });

        return server.answer === null
          ? Effect.fail(
              new HttpClientError.HttpClientError({
                reason: new HttpClientError.TransportError({
                  cause: "unreachable",
                  request,
                }),
              })
            )
          : Effect.succeed(
              HttpClientResponse.fromWeb(request, server.answer())
            );
      })
    )
  );

export const signInServer = (server: Answering) =>
  signInServerLive({ origin: ORIGIN }).pipe(Layer.provide(client(server)));
