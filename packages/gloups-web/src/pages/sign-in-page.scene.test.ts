import { describe, it } from "bun:test";

import { Effect, Redacted } from "effect";
import type { Component } from "effect/ui";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";

import { AppNavigation } from "../navigation.ts";
import {
  ContinueWith,
  SignIn,
  SignInMessage,
  SignInPageNoDeps,
} from "./sign-in-page.ts";

const { role } = HtmlLocator;
const email = HtmlLocator.label("Email");
const password = HtmlLocator.label("Password");
const submit = role("button", { name: "Sign in" });
const alert = role("alert");
const google = role("button", { name: "Continue with Google" });

const credentials = {
  email: "person@example.test",
  password: Redacted.make("synthetic-password"),
};

const signIn = SignIn.make({ ...credentials, mode: "sign-in" });
const goToAgents = AppNavigation.Agents.push();

const scene = (
  test: (s: HtmlScene.Steps<typeof SignInPageNoDeps>) => void,
  props: Partial<Component.Props<typeof SignInPageNoDeps>> = {}
) =>
  HtmlScene.make(SignInPageNoDeps, {
    fromAgent: false,
    providers: [],
    ...props,
  }).pipe(
    Effect.map((s) => test(s)),
    Effect.scoped,
    Effect.runPromise
  );

const fill = (s: HtmlScene.Steps<typeof SignInPageNoDeps>) =>
  s
    .type(email, credentials.email)
    .type(password, Redacted.value(credentials.password));

describe("signing in", () => {
  it("sends what was typed, then opens the connected assistants", () =>
    scene((s) => {
      s.expect(role("heading"))
        .toHaveText("Sign in to Gloups")
        .expect(password)
        .toHaveAttribute("autocomplete", "current-password");
      fill(s)
        .click(submit)
        .expectExact(signIn)
        .resolve(SignIn, SignInMessage.SucceededSignIn({ leaving: false }))
        .expectExact(goToAgents)
        .resolve(goToAgents, "navigated")
        .expect(password)
        .toHaveValue("");
    }));

  it("waits for one answer, and keeps the fields and the button in reach", () =>
    scene((s) => {
      fill(s)
        .submit(password)
        .keepPending(SignIn)
        .expect(email)
        .toHaveAttribute("readonly")
        .expect(submit)
        .toHaveAttribute("aria-disabled", "true")
        .expect(submit)
        .toBeEnabled()
        // A second Enter, a provider and the other mode all wait.
        .submit(password)
        .click("Create an account")
        .expect(submit)
        .toExist()
        .expectExact(signIn)
        .resolve(
          SignIn,
          SignInMessage.FailedSignIn({ code: "INVALID_EMAIL_OR_PASSWORD" })
        )
        .expect(submit)
        .toHaveAttribute("aria-disabled", false);
    }));

  it("says why it was refused, and keeps what was typed", () =>
    scene((s) => {
      fill(s)
        .click(submit)
        .resolve(
          SignIn,
          SignInMessage.FailedSignIn({ code: "INVALID_EMAIL_OR_PASSWORD" })
        )
        .expect(alert)
        .toHaveText("That email and password do not match.")
        .expect(email)
        .toHaveValue(credentials.email)
        .click(submit)
        .expect(alert)
        .toBeAbsent()
        .resolve(SignIn, SignInMessage.FailedSignIn({ code: "NETWORK" }))
        .expect(alert)
        .toHaveText(/could not be reached/u);
    }));
});

describe("creating an account", () => {
  it.each([
    [
      "someone on their own",
      false,
      "It is the same account in the Gloups app.",
    ],
    [
      "someone an agent sent",
      true,
      "An assistant asked to connect to your Gloups. Create your account first, then choose what it may do.",
    ],
  ])("tells %s what it is for", (_, fromAgent, lead) =>
    scene(
      (s) => {
        s.click("Create an account").expect(Locator.text(lead)).toExist();
      },
      { fromAgent }
    )
  );

  it("shows the password rule and the terms, and sends the new account", () =>
    scene((s) => {
      s.expect(role("link", { name: "Terms of Use" }))
        .toBeAbsent()
        .click("Create an account")
        .expect(role("heading"))
        .toHaveText("Create your account")
        .expect(password)
        .toHaveAttribute("autocomplete", "new-password")
        .expect(Locator.text("At least 8 characters."))
        .toExist()
        .expect(role("link", { name: "Terms of Use" }))
        .toHaveAttribute("href", "https://gloups.app/terms")
        .expect(role("link", { name: "Privacy Policy" }))
        .toHaveAttribute("href", "https://gloups.app/privacy");
      fill(s)
        .click(role("button", { name: "Create account" }))
        .expectExact(SignIn.make({ ...credentials, mode: "create" }))
        .resolve(
          SignIn,
          SignInMessage.FailedSignIn({ code: "USER_ALREADY_EXISTS" })
        )
        .expect(alert)
        .toHaveText("An account already uses this email. Sign in instead.")
        // Going back to sign-in takes the reason away and keeps the fields.
        .click(submit)
        .expect(alert)
        .toBeAbsent()
        .expect(email)
        .toHaveValue(credentials.email);
    }));
});

describe("signing in for an assistant", () => {
  it("says so, and leaves the browser to go on by itself", () =>
    scene(
      (s) => {
        s.expect(Locator.text(/An assistant asked to connect/u)).toExist();
        fill(s)
          .click(submit)
          .resolve(SignIn, SignInMessage.SucceededSignIn({ leaving: true }))
          .expectNone()
          .expect(submit)
          .toHaveAttribute("aria-disabled", "true");
      },
      { fromAgent: true }
    ));

  it("opens the connected assistants when the API sends nobody on", () =>
    scene(
      (s) => {
        fill(s)
          .click(submit)
          .resolve(SignIn, SignInMessage.SucceededSignIn({ leaving: false }))
          .resolve(goToAgents, "navigated");
      },
      { fromAgent: true }
    ));
});

describe("signing in with a provider", () => {
  it("offers none that the API is not set up for", () =>
    scene((s) => {
      s.expect(google)
        .toBeAbsent()
        .expect(Locator.text("or with your email"))
        .toBeAbsent();
    }));

  it("leaves for the one that was picked, once", () =>
    scene(
      (s) => {
        s.expect(role("button", { name: "Continue with Apple" }))
          .toExist()
          .click(google)
          .keepPending(ContinueWith)
          .click(google)
          .expectExact(
            ContinueWith.make({ fromAgent: true, provider: "google" })
          )
          .resolve(
            ContinueWith,
            SignInMessage.SucceededSignIn({ leaving: true })
          )
          .expectNone()
          .expect(google)
          .toHaveAttribute("aria-disabled", "true");
      },
      { fromAgent: true, providers: ["google", "apple"] }
    ));

  it("can be used again after Back, or after a refusal", () =>
    scene(
      (s) => {
        s.click(google)
          .resolve(
            ContinueWith,
            SignInMessage.SucceededSignIn({ leaving: true })
          )
          .subscription("came-back", SignInMessage.CameBack())
          .expect(google)
          .toHaveAttribute("aria-disabled", false)
          .click(google)
          .resolve(ContinueWith, SignInMessage.FailedSignIn({ code: "X" }))
          .expect(alert)
          .toHaveText("Something went wrong. Try again.")
          .expect(google)
          .toHaveAttribute("aria-disabled", false);
      },
      { providers: ["google"] }
    ));
});
