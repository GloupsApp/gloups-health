import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@gloups/contracts";
import { Array as Arr, Effect, Redacted, Schema, Stream } from "effect";
import { Command, Component, Head, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import {
  buttonClass,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  ErrorText,
  InputClass,
  Separator,
  Wordmark,
} from "#components/ui";
import { messageFor } from "#domain/session/refusal";
import type { SignedIn } from "#session/services/web-auth";
import { SocialProvider, WebAuth } from "#session/services/web-auth";

import { AppNavigation } from "../navigation.ts";

const Mode = Schema.Literals(["sign-in", "create"]);
const Secret = Schema.Redacted(Schema.String);

const PROVIDER_NAMES: Record<SocialProvider, string> = {
  apple: "Apple",
  google: "Google",
};

export const SignInMessage = UiSchema.TaggedEnum({
  CameBack: {},
  ClickedMode: {},
  ClickedProvider: { provider: SocialProvider },
  FailedSignIn: { code: Schema.String },
  SubmittedForm: {},
  SucceededSignIn: { leaving: Schema.Boolean },
  UpdatedEmail: { email: Schema.String },
  UpdatedPassword: { password: Secret },
});

const outcome = Effect.match({
  onFailure: ({ code }: { readonly code: string }) =>
    SignInMessage.FailedSignIn({ code }),
  onSuccess: ({ leaving }: SignedIn) =>
    SignInMessage.SucceededSignIn({ leaving }),
});

/** Signs in with an email address and a password, or opens an account with them. */
export class SignIn extends Command.Service<SignIn>()("session/SignIn", {
  args: { email: Schema.String, mode: Mode, password: Secret },
  success: SignInMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* makeSignIn() {
      const auth = yield* WebAuth;

      return ({ mode, ...credentials }) =>
        (mode === "create"
          ? auth.createAccount(credentials)
          : auth.signIn(credentials)
        ).pipe(outcome);
    })
  );
}

/** Leaves for Google or Apple, which send the person back here signed in. */
export class ContinueWith extends Command.Service<ContinueWith>()(
  "session/ContinueWith",
  {
    args: { fromAgent: Schema.Boolean, provider: SocialProvider },
    success: SignInMessage,
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* makeContinueWith() {
      const auth = yield* WebAuth;

      return ({ fromAgent, provider }) =>
        auth.continueWith(provider, fromAgent).pipe(outcome);
    })
  );
}

export const SignInPageNoDeps = Html.component({
  message: SignInMessage,
  model: Schema.Struct({
    /** From the request until the browser leaves or the API says no. */
    busy: Schema.Boolean,
    email: Schema.String,
    error: Schema.NullOr(Schema.String),
    mode: Mode,
    password: Secret,
  }),
  name: "SignInPage",
  props: Schema.Struct({
    /** An agent sent the person here, and gets them back once they sign in. */
    fromAgent: Schema.Boolean,
    /** The social sign-ins to offer. */
    providers: Schema.Array(SocialProvider),
  }),
}).make({
  head: () => [Head.title("Sign in")],
  init: () => ({
    busy: false,
    email: "",
    error: null,
    mode: "sign-in" as const,
    password: Redacted.make(""),
  }),
  subscriptions: ({ model }) => [
    model.busy &&
      Subscription.make(
        "came-back",
        WebAuth.cameBack.pipe(Stream.as(SignInMessage.CameBack()))
      ),
  ],
  update: {
    CameBack: ($) => $.evolve({ busy: false }),
    ClickedMode: ($) =>
      $.model.busy
        ? $.model
        : $.evolve({
            error: null,
            mode: (mode) => (mode === "create" ? "sign-in" : "create"),
          }),
    ClickedProvider: ($, { provider }) =>
      $.model.busy
        ? $.model
        : $.evolve({ busy: true, error: null }).run(
            ContinueWith.make({ fromAgent: $.props.fromAgent, provider })
          ),
    FailedSignIn: ($, { code }) =>
      $.evolve({ busy: false, error: messageFor(code) }),
    SubmittedForm: ($) => {
      const { busy, email, mode, password } = $.model;

      return busy
        ? $.model
        : $.evolve({ busy: true, error: null }).run(
            SignIn.make({ email, mode, password })
          );
    },
    SucceededSignIn: ($, { leaving }) =>
      leaving
        ? $.evolve({ password: Redacted.make("") })
        : $.evolve({ password: Redacted.make("") }).run(
            AppNavigation.Agents.push().pipe(Command.asNoop)
          ),
    UpdatedEmail: ($, { email }) => $.evolve({ email }),
    UpdatedPassword: ($, { password }) => $.evolve({ password }),
  },
  view: (h, { busy, email, error, mode, password }) => {
    const create = mode === "create";
    const waiting = { "aria-disabled": busy ? "true" : undefined } as const;
    const locked = { readonly: busy ? "" : undefined };

    return h.div(
      Wordmark(h),
      Card(h).children(
        CardHeader(h).children(
          CardTitle(h).children(
            create ? "Create your account" : "Sign in to Gloups"
          ),
          CardDescription(h).children(
            h.props.fromAgent
              ? `An assistant asked to connect to your Gloups. ${
                  create ? "Create your account" : "Sign in"
                } first, then choose what it may do.`
              : create
                ? "It is the same account in the Gloups app."
                : "Use the account you have in the Gloups app."
          )
        ),
        CardContent(h)
          .class("grid gap-5")
          .children(
            h.props.providers.length > 0 &&
              h.div.class("grid gap-5").children(
                h.div.class("grid gap-3").children(
                  Arr.map(h.props.providers, (provider) =>
                    h.button
                      .key(provider)
                      .class(buttonClass("outline"))
                      .attrs({ ...waiting, type: "button" })
                      .on("click", SignInMessage.ClickedProvider({ provider }))
                      .children(`Continue with ${PROVIDER_NAMES[provider]}`)
                  )
                ),
                h.div
                  .class(
                    "text-muted-foreground flex items-center gap-3 text-xs"
                  )
                  .children(
                    Separator(h, "flex-1"),
                    "or with your email",
                    Separator(h, "flex-1")
                  )
              ),
            h.form
              .class("grid gap-4")
              .on("submit", SignInMessage.SubmittedForm())
              .children(
                h.div.class("grid gap-2").children(
                  h.label
                    .class("text-sm leading-none font-medium")
                    .attr("for", h.id("email"))
                    .children("Email"),
                  h.input
                    .class(InputClass)
                    .attrs({
                      ...locked,
                      autocomplete: "email",
                      id: h.id("email"),
                      required: "",
                      type: "email",
                    })
                    .value(email)
                    .on("input", ({ value }) =>
                      SignInMessage.UpdatedEmail({ email: value })
                    )
                ),
                h.div.class("grid gap-2").children(
                  h.label
                    .class("text-sm leading-none font-medium")
                    .attr("for", h.id("password"))
                    .children("Password"),
                  h.input
                    .class(InputClass)
                    .attrs({
                      ...locked,
                      "aria-describedby": create ? h.id("rule") : undefined,
                      autocomplete: create
                        ? "new-password"
                        : "current-password",
                      id: h.id("password"),
                      maxlength: `${PASSWORD_MAX_LENGTH}`,
                      minlength: `${PASSWORD_MIN_LENGTH}`,
                      required: "",
                      type: "password",
                    })
                    .value(Redacted.value(password))
                    .on("input", ({ value }) =>
                      SignInMessage.UpdatedPassword({
                        password: Redacted.make(value),
                      })
                    ),
                  create &&
                    h.p
                      .class("text-muted-foreground text-xs")
                      .attr("id", h.id("rule"))
                      .children(`At least ${PASSWORD_MIN_LENGTH} characters.`)
                ),
                error !== null && ErrorText(h).children(error),
                h.button
                  .class(buttonClass("default"))
                  .attrs({ ...waiting, type: "submit" })
                  .children(create ? "Create account" : "Sign in")
              ),
            create &&
              h.p
                .class("text-muted-foreground text-xs")
                .children(
                  "By creating an account you accept the ",
                  h.a
                    .class("underline")
                    .attr("href", "https://gloups.app/terms")
                    .children("Terms of Use"),
                  ". The ",
                  h.a
                    .class("underline")
                    .attr("href", "https://gloups.app/privacy")
                    .children("Privacy Policy"),
                  " says what Gloups does with your information."
                )
          ),
        CardFooter(h)
          .class("text-muted-foreground justify-center text-sm")
          .children(
            create ? "Already have an account?" : "New to Gloups?",
            h.button
              .class(buttonClass("link", "inline"))
              .attrs({ ...waiting, type: "button" })
              .on("click", SignInMessage.ClickedMode())
              .children(create ? "Sign in" : "Create an account")
          )
      )
    );
  },
});

export const SignInPage = SignInPageNoDeps.pipe(
  Component.provide([SignIn.layer, ContinueWith.layer])
);
