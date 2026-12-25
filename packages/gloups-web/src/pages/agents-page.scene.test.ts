import { describe, it } from "bun:test";

import type { ConnectedAgent } from "@gloups/contracts";
import {
  AgentNotConnected,
  SignedOut,
  TooManyRequests,
} from "@gloups/contracts";
import { DateTime, Effect } from "effect";
import { HttpApiClientError } from "effect/http-api";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";

import { AppNavigation } from "../navigation.ts";
import {
  AgentsMessage,
  AgentsPageNoDeps,
  DisconnectAgent,
  Focus,
  SignOut,
} from "./agents-page.ts";

const agent: ConnectedAgent = {
  clientId: "synthetic-1",
  connectedAt: DateTime.makeUnsafe("2026-12-01T10:00:00Z"),
  name: "Synthetic assistant",
  scopes: ["meals:read", "meals:write"],
  uri: "https://assistant.example/about",
};

const other: ConnectedAgent = {
  ...agent,
  clientId: "synthetic-2",
  name: "Other assistant",
  uri: null,
};

const { role } = HtmlLocator;
const disconnect = role("button", { name: "Disconnect Synthetic assistant" });
const confirm = role("button", { name: "Disconnect" });
const signOut = role("button", { name: "Sign out" });
const status = role("status");
const alert = role("alert");
const unreachable = HttpApiClientError.HttpApiClientError.make({
  kind: "TransportError",
});
const goToSignIn = AppNavigation.SignIn.push();

const scene = (test: (s: HtmlScene.Steps<typeof AgentsPageNoDeps>) => void) =>
  HtmlScene.make(AgentsPageNoDeps, {}).pipe(
    Effect.map((s) => test(s)),
    Effect.scoped,
    Effect.runPromise
  );

/** Asks to disconnect the synthetic assistant, up to the question. */
const ask = (s: HtmlScene.Steps<typeof AgentsPageNoDeps>) =>
  s
    .loaded("agents", [agent, other])
    .click(disconnect)
    .expectExact(Focus.confirm)
    .resolve(Focus.confirm, { found: true });

describe("the list of connected assistants", () => {
  it("shows who can reach what, and since when", () =>
    scene((s) => {
      s.expect(status)
        .toHaveText("Loading…")
        .expect(signOut)
        .toBeAbsent()
        .loaded("agents", [agent])
        .expect(role("listitem"))
        .toHaveText(/assistant\.example · connected 1 December 2026/u)
        .expect(role("listitem"))
        .toHaveText(/Read your meals, Log and change meals/u)
        .loaded("agents", [other])
        .expect(role("listitem"))
        .toHaveText(/Other assistantconnected 1 December 2026/u);
    }));

  it("says how to connect a first one", () =>
    scene((s) => {
      s.loaded("agents", [])
        .expect(Locator.text(/^No assistant yet\./u))
        .toExist()
        .expect(Locator.text("http://127.0.0.1:3000/mcp"))
        .toExist();
    }));

  it("sends someone signed out to sign in", () =>
    scene((s) => {
      s.loadFailed("agents", SignedOut.make({}))
        .expect(role("link", { name: "Sign in" }))
        .toHaveAttribute("href", "/sign-in")
        .expect(signOut)
        .toBeAbsent();
    }));

  it("says why it could not be read", () =>
    scene((s) => {
      s.loadFailed("agents", unreachable)
        .expect(alert)
        .toHaveText(/could not be reached/u);
    }));
});

describe("disconnecting an assistant", () => {
  it("asks first, then says it is done", () =>
    scene((s) => {
      ask(s)
        .click(confirm)
        .expectExact(
          DisconnectAgent.make({ params: { clientId: agent.clientId } })
        )
        .resolve(DisconnectAgent, undefined)
        .expectExact(Focus.notice)
        .resolve(Focus.notice, { found: true })
        .loaded("agents", [other])
        .expect(status)
        .toHaveText("Synthetic assistant is disconnected.");
    }));

  it("keeps it, and gives the focus back to its button", () =>
    scene((s) => {
      ask(s)
        .click("Keep")
        .expectExact(Focus.asked)
        .resolve(Focus.asked, { found: true })
        .expect(disconnect)
        .toExist();
    }));

  it("waits for the answer before anything else, with every button in reach", () =>
    scene((s) => {
      ask(s)
        .click(confirm)
        .keepPending(DisconnectAgent)
        .expect(confirm)
        .toBeEnabled()
        .expect(confirm)
        .toHaveAttribute("aria-disabled", "true")
        .click(confirm)
        .click("Keep")
        .click(role("button", { name: "Disconnect Other assistant" }))
        .click(signOut)
        .expectExact(
          DisconnectAgent.make({ params: { clientId: agent.clientId } })
        )
        .fail(DisconnectAgent, TooManyRequests.make({}))
        .expectExact(Focus.error)
        .resolve(Focus.error, { found: true })
        .expect(alert)
        .toHaveText("Too many tries. Wait a minute, then try again.")
        .expect(confirm)
        .toHaveAttribute("aria-disabled", false);
    }));

  it("counts one already gone as disconnected", () =>
    scene((s) => {
      ask(s)
        .click(confirm)
        .fail(DisconnectAgent, AgentNotConnected.make({}))
        .resolve(Focus.notice, { found: true })
        .loaded("agents", [])
        .expect(status)
        .toHaveText("Synthetic assistant is disconnected.");
    }));

  it("says so when the session ended meanwhile", () =>
    scene((s) => {
      ask(s)
        .click(confirm)
        .fail(DisconnectAgent, SignedOut.make({}))
        .expectExact(Focus.error)
        .resolve(Focus.error, { found: true })
        .loadFailed("agents", SignedOut.make({}))
        .expect(alert)
        .toHaveText("You are signed out. Sign in, then try again.")
        .expect(role("link", { name: "Sign in" }))
        .toExist();
    }));

  it("says once that nothing can be reached, even when the list cannot either", () =>
    scene((s) => {
      ask(s)
        .click(confirm)
        .fail(DisconnectAgent, unreachable)
        .resolve(Focus.error, { found: true })
        .loadFailed("agents", unreachable)
        .expect(alert)
        .toHaveText(/could not be reached/u);
    }));
});

describe("signing out", () => {
  it("goes to sign-in", () =>
    scene((s) => {
      s.loaded("agents", [])
        .click(signOut)
        .resolve(SignOut, AgentsMessage.SucceededSignOut())
        .expectExact(goToSignIn)
        .resolve(goToSignIn, "navigated");
    }));

  it("says why it could not", () =>
    scene((s) => {
      s.loaded("agents", [])
        .click(signOut)
        .resolve(SignOut, AgentsMessage.FailedSignOut({ code: "NETWORK" }))
        .expectExact(Focus.error)
        .resolve(Focus.error, { found: true })
        .expect(alert)
        .toHaveText(/could not be reached/u)
        .expect(signOut)
        .toHaveAttribute("aria-disabled", false);
    }));
});
