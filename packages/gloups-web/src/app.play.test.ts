import { describe, expect, it } from "bun:test";

import {
  AgentNotConnected,
  EdgeApi,
  RateLimit,
  SignedIn,
  SignedInPerson,
  SignedOut,
  SignedWebhook,
} from "@gloups/contracts";
import { Array as Arr, DateTime, Effect, Layer, Redacted } from "effect";
import { HttpServer } from "effect/http";
import { HttpApiBuilder, HttpApiTest } from "effect/http-api";
import { Component, Router } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";

import { AccountClient } from "#agents/services/account-client";
import { Refused } from "#domain/session/refusal";
import type { Credentials, WebAuth } from "#session/services/web-auth";
import { webAuthFake } from "#session/services/web-auth.fake";

import { AppNoDeps } from "./app.ts";
import { AppNavigation } from "./navigation.ts";
import { AppRoute } from "./routes.ts";

/** What the API makes of the person's cookie. A test changes it as it goes. */
interface Session {
  check: Effect.Effect<void, SignedOut>;
}

const signedOut = Effect.fail(SignedOut.make({}));

/** An API with one connected assistant, in memory. */
const makeApi = (session: Session) => {
  const agents = new Map([
    [
      "synthetic-1",
      {
        clientId: "synthetic-1",
        connectedAt: DateTime.makeUnsafe("2026-12-01T10:00:00Z"),
        name: "Synthetic assistant",
        scopes: ["meals:read" as const],
        uri: null,
      },
    ],
  ]);

  // The real client and handlers, through the real encoding.
  return HttpApiTest.groups(EdgeApi, ["agents"]).pipe(
    Effect.provide(
      HttpApiBuilder.group(EdgeApi, "agents", (handlers) =>
        handlers
          .handle("list", () => Effect.sync(() => [...agents.values()]))
          .handle("disconnect", ({ params: { clientId } }) =>
            Effect.suspend(() =>
              agents.delete(clientId)
                ? Effect.void
                : Effect.fail(AgentNotConnected.make({}))
            )
          )
      )
    ),
    Effect.provide([
      HttpServer.layerServices,
      Layer.succeed(RateLimit, (handle) => handle),
      Layer.succeed(SignedWebhook, (handle) => handle),
      Layer.succeed(SignedIn, (handle) =>
        Effect.suspend(() => session.check).pipe(
          Effect.andThen(
            Effect.provideService(handle, SignedInPerson, {
              personId: "synthetic",
            })
          )
        )
      ),
    ])
  );
};

interface Setting {
  readonly auth?: Partial<WebAuth["Service"]>;
  readonly session?: Session;
}

/** Opens the whole site at an address, over a fake sign-in and API. */
const open = ({ auth, session = { check: Effect.void } }: Setting = {}) =>
  HtmlPlay.make(
    AppNoDeps.pipe(
      Component.provide([
        webAuthFake(auth),
        Layer.effect(AccountClient, makeApi(session)),
      ])
    ),
    Router.props(AppRoute)
  );

/** What `main.ts` provides, in memory. */
const at = (url: string) =>
  Effect.provide(
    Router.memory({ routes: AppRoute, url }).pipe(
      Layer.provideMerge(TestHost.layer())
    )
  );

const { label, role } = HtmlLocator;
const heading = role("heading");
const status = role("status");
const disconnect = role("button", { name: "Disconnect Synthetic assistant" });

describe("the web site", () => {
  it("signs in, then disconnects an assistant, keeping the keyboard's place", () => {
    const sent: Credentials[] = [];

    return Effect.gen(function* () {
      const play = yield* open({
        auth: {
          signIn: (credentials) =>
            Effect.sync(() => {
              sent.push(credentials);

              return { leaving: false };
            }),
        },
      });

      yield* play.type(label("Email"), "person@example.test");
      yield* play.type(label("Password"), "synthetic-password");
      yield* play.click(role("button", { name: "Sign in" }));
      expect(
        Arr.map(sent, ({ email, password }) => [
          email,
          Redacted.value(password),
        ])
      ).toEqual([["person@example.test", "synthetic-password"]]);

      yield* play.expect(heading).toHaveText("Connected assistants");
      expect(play.root.head().title).toBe("Connected assistants · Gloups");

      yield* play.click(disconnect);
      yield* play.expect(role("button", { name: "Disconnect" })).toBeFocused();
      yield* play.click("Keep");
      yield* play.expect(disconnect).toBeFocused();
      yield* play.click(disconnect);
      yield* play.click(role("button", { name: "Disconnect" }));
      yield* play
        .expect(status)
        .toHaveText("Synthetic assistant is disconnected.");
      yield* play.expect(status).toBeFocused();
      yield* play.expect(role("listitem")).toBeAbsent();
    }).pipe(at("/sign-in"), Effect.scoped, Effect.runPromise);
  });

  it("keeps what was typed when sign-in is refused", () =>
    Effect.gen(function* () {
      const play = yield* open({
        auth: {
          signIn: () =>
            Effect.fail(Refused.make({ code: "INVALID_EMAIL_OR_PASSWORD" })),
        },
      });

      yield* play.type(label("Email"), "person@example.test");
      yield* play.type(label("Password"), "wrong-password");
      yield* play.click(role("button", { name: "Sign in" }));
      yield* play
        .expect(role("alert"))
        .toHaveText("That email and password do not match.");
      yield* play.expect(label("Email")).toHaveValue("person@example.test");
    }).pipe(at("/sign-in"), Effect.scoped, Effect.runPromise));

  it("grants an assistant only what stayed ticked", () => {
    const answers: (readonly [boolean, string | null])[] = [];

    return Effect.gen(function* () {
      const play = yield* open({
        auth: {
          answer: (...answer) => Effect.sync(() => void answers.push(answer)),
        },
      });

      yield* play.click(role("checkbox", { name: /Log and change meals/u }));
      yield* play.click(role("button", { name: "Allow" }));
      expect(answers).toEqual([[true, "meals:read offline_access"]]);
      yield* play
        .expect(status)
        .toHaveText("Taking you back to Synthetic assistant…");
    }).pipe(
      at(
        "/consent?client_id=synthetic&redirect_uri=https%3A%2F%2Fassistant.example%2Fcallback&scope=meals%3Aread+meals%3Awrite+offline_access&sig=signed"
      ),
      Effect.scoped,
      Effect.runPromise
    );
  });

  it("shows the list to someone who signs in after they were turned away", () => {
    const session: Session = { check: signedOut };

    return Effect.gen(function* () {
      const play = yield* open({
        auth: {
          signIn: () =>
            Effect.sync(() => {
              session.check = Effect.void;

              return { leaving: false };
            }),
        },
        session,
      });

      yield* play.expect(role("link", { name: "Sign in" })).toExist();
      yield* AppNavigation.SignIn.push().effect;
      yield* play.type(label("Email"), "person@example.test");
      yield* play.type(label("Password"), "synthetic-password");
      yield* play.click(role("button", { name: "Sign in" }));
      yield* play.expect(disconnect).toExist();
    }).pipe(at("/agents"), Effect.scoped, Effect.runPromise);
  });

  it("keeps the keyboard's place when the session ends during a disconnect", () => {
    const session: Session = { check: Effect.void };

    return Effect.gen(function* () {
      const play = yield* open({ session });

      yield* play.click(disconnect);
      session.check = signedOut;
      yield* play.click(role("button", { name: "Disconnect" }));
      yield* play.expect(role("listitem")).toBeAbsent();
      yield* play.expect(role("link", { name: "Sign in" })).toExist();
      yield* play.expect(role("alert")).toBeFocused();
    }).pipe(at("/agents"), Effect.scoped, Effect.runPromise);
  });

  it("does not bring the list back once the person has signed out", () => {
    const session: Session = { check: Effect.void };

    return Effect.gen(function* () {
      const router = yield* Router.Router;
      const play = yield* open({
        auth: {
          signOut: Effect.sync(() => {
            // The answer to the next request never comes.
            session.check = Effect.never;
          }),
        },
        session,
      });

      yield* play.expect(disconnect).toExist();
      yield* play.click(role("button", { name: "Sign out" }));
      yield* play.expect(heading).toHaveText("Sign in to Gloups");
      yield* router.back;
      yield* play.expect(heading).toHaveText("Connected assistants");
      yield* play.expect(disconnect).toBeAbsent();
    }).pipe(at("/agents"), Effect.scoped, Effect.runPromise);
  });

  it.each([
    ["/", "Your Gloups, anywhere", "/agents"],
    ["/nowhere", "Page not found", "/"],
  ])("opens %s, with a way on", (url, title, next) =>
    Effect.gen(function* () {
      const play = yield* open();

      yield* play.expect(heading).toHaveText(title);
      yield* play.expect(role("link")).toHaveAttribute("href", next);
    }).pipe(at(url), Effect.scoped, Effect.runPromise)
  );

  it("tells someone an assistant sent why they have to sign in", () =>
    Effect.gen(function* () {
      const play = yield* open();

      yield* play
        .expect(Locator.text(/An assistant asked to connect/u))
        .toExist();
    }).pipe(at("/sign-in?client_id=agent"), Effect.scoped, Effect.runPromise));
});
