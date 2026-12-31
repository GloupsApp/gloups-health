import { describe, it } from "bun:test";

import { Effect } from "effect";
import type { Component } from "effect/ui";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";

import { Refused } from "#domain/session/refusal";

import {
  ConsentMessage,
  ConsentPageNoDeps,
  DecideConsent,
} from "./consent-page.ts";

const { role } = HtmlLocator;
const heading = role("heading");
const allow = role("button", { name: "Allow" });
const deny = role("button", { name: "Don’t allow" });
const read = role("checkbox", { name: /Read your meals/u });
const write = role("checkbox", { name: /Log and change meals/u });
const alert = role("alert");

const agent = {
  client_name: "Synthetic assistant",
  client_uri: "https://assistant.example/about",
};

const scene = (
  test: (s: HtmlScene.Steps<typeof ConsentPageNoDeps>) => void,
  props: Partial<Component.Props<typeof ConsentPageNoDeps>> = {}
) =>
  HtmlScene.make(ConsentPageNoDeps, {
    clientId: "synthetic",
    redirectUri: "https://assistant.example/callback",
    scope: "meals:read meals:write offline_access",
    ...props,
  }).pipe(
    Effect.map((s) => test(s)),
    Effect.scoped,
    Effect.runPromise
  );

describe("connecting an assistant", () => {
  it("says who asks and for what, all of it ticked, once it knows", () =>
    scene((s) => {
      s.expect(role("status"))
        .toHaveText("Loading…")
        .expect(allow)
        .toBeAbsent()
        .loaded("client", agent)
        .expect(heading)
        .toHaveText("Synthetic assistant wants to connect to your Gloups")
        .expect(Locator.text(/comes from assistant\.example/u))
        .toExist()
        .expect(role("checkbox"))
        .toHaveCount(2)
        .expect(read)
        .toBeChecked()
        .expect(write)
        .toBeChecked();
    }));

  it("says where the access goes, and warns when it is not where the assistant says it lives", () =>
    scene(
      (s) => {
        s.loaded("client", {
          client_name: "Synthetic assistant",
          client_uri: "https://assistant.example",
        })
          .expect(Locator.text("evil.example"))
          .toExist()
          .expect(alert)
          .toHaveText(/not the site it says it comes from/u);
      },
      { redirectUri: "https://evil.example/callback" }
    ));

  it("warns of nothing when the two agree", () =>
    scene((s) => {
      s.loaded("client", agent)
        .expect(Locator.text("assistant.example"))
        .toExist()
        .expect(alert)
        .toBeAbsent();
    }));

  it("warns of nothing when the access stays on this device", () =>
    scene(
      (s) => {
        s.loaded("client", agent)
          .expect(Locator.text("an app on this device"))
          .toExist()
          .expect(alert)
          .toBeAbsent();
      },
      { redirectUri: "http://127.0.0.1:4100/callback" }
    ));

  it("owns up to what the assistant did not say", () =>
    scene((s) => {
      s.loaded("client", {})
        .expect(heading)
        .toHaveText("An assistant wants to connect to your Gloups")
        .expect(Locator.text(/did not say where it comes from/u))
        .toExist();
    }));

  it("allows only what stayed ticked, once, then says it is leaving", () =>
    scene((s) => {
      s.loaded("client", agent)
        .click(write)
        .click(allow)
        .keepPending(DecideConsent)
        .click(allow)
        .click(deny)
        .expectExact(
          DecideConsent.make({
            accept: true,
            scope: "meals:read offline_access",
          })
        )
        .resolve(DecideConsent, ConsentMessage.SucceededDecideConsent())
        .expect(role("status"))
        .toHaveText("Taking you back to Synthetic assistant…")
        .expect(allow)
        .toHaveAttribute("aria-disabled", "true")
        // Back shows the page again: it can be answered again.
        .subscription("came-back", ConsentMessage.CameBack())
        .expect(role("status"))
        .toBeAbsent()
        .expect(allow)
        .toHaveAttribute("aria-disabled", false);
    }));

  it("cannot allow nothing, and ticks again in the order it was asked", () =>
    scene((s) => {
      s.loaded("client", agent)
        .click(read)
        .click(write)
        .expect(allow)
        .toBeDisabled()
        .click(write)
        .click(read)
        .click(allow)
        .expectExact(
          DecideConsent.make({
            accept: true,
            scope: "meals:read meals:write offline_access",
          })
        )
        .resolve(DecideConsent, ConsentMessage.SucceededDecideConsent());
    }));

  it("tells the assistant no", () =>
    scene((s) => {
      s.loaded("client", agent)
        .click(deny)
        .expectExact(DecideConsent.make({ accept: false, scope: null }))
        .resolve(DecideConsent, ConsentMessage.SucceededDecideConsent())
        .expect(role("status"))
        .toHaveText(/Taking you back/u);
    }));

  it("says why the answer was refused, and can be answered again", () =>
    scene((s) => {
      s.loaded("client", agent)
        .click(allow)
        .resolve(
          DecideConsent,
          ConsentMessage.FailedDecideConsent({ code: "invalid_signature" })
        )
        .expect(alert)
        .toHaveText(/This link has expired/u)
        .click(deny)
        .expect(alert)
        .toBeAbsent()
        .resolve(DecideConsent, ConsentMessage.SucceededDecideConsent());
    }));
});

describe("when there is nothing to answer", () => {
  it("says there is nothing to connect without an assistant", () =>
    scene(
      (s) => {
        s.expect(heading)
          .toHaveText("Nothing to connect")
          .expect(role("button"))
          .toBeAbsent();
      },
      { clientId: "" }
    ));

  it("allows nothing that does not say where the access goes", () =>
    scene(
      (s) => {
        s.loaded("client", agent)
          .expect(heading)
          .toHaveText("Nothing to connect")
          .expect(role("button"))
          .toBeAbsent();
      },
      { redirectUri: null }
    ));

  it("says there is nothing to allow when no permission is known", () =>
    scene(
      (s) => {
        s.loaded("client", agent)
          .expect(heading)
          .toHaveText("Nothing to allow")
          .expect(role("button"))
          .toBeAbsent();
      },
      { scope: "admin offline_access" }
    ));

  it("says why it cannot tell who is asking", () =>
    scene((s) => {
      s.loadFailed("client", Refused.make({ code: "UNAUTHORIZED" }))
        .expect(alert)
        .toHaveText(/You are signed out\. Go back to your assistant/u)
        .expect(allow)
        .toBeAbsent();
    }));
});
