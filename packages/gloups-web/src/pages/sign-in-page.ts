import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@gloups/contracts";
import { Array as Arr, Layer, Redacted, Schema } from "effect";
import { Command, Component, Head, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import {
  buttonClass,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  InputClass,
  Separator,
  Wordmark,
} from "../components/ui";
import { ActionOutcome, CredentialsMode } from "../lib/api/shared";
import { SignInWithPassword } from "../lib/api/sign-in-with-password";
import { SignInWithProvider } from "../lib/api/sign-in-with-provider";
import type { SocialProvider } from "../lib/config";
import { SOCIAL_PROVIDERS } from "../lib/config";
import { messageFor } from "../lib/messages";
import { AppRoute } from "../routes";

const AppNavigation = Router.navigable(AppRoute);

const PROVIDER_NAMES: Record<SocialProvider, string> = {
  apple: "Apple",
  google: "Google",
};

const SignInMessage = UiSchema.TaggedEnum({
  ClickedSocial: { provider: Schema.Literals(["google", "apple"]) },
  CompletedPassword: { outcome: ActionOutcome },
  CompletedSocial: { outcome: ActionOutcome },
  SubmittedForm: {},
  ToggledMode: {},
  UpdatedEmail: { email: Schema.String },
  UpdatedPassword: { password: Schema.Redacted(Schema.String) },
});

const SignInPageBase = Html.component({
  message: SignInMessage,
  model: Schema.Struct({
    email: Schema.String,
    errorCode: Schema.NullOr(Schema.String),
    mode: CredentialsMode,
    password: Schema.Redacted(Schema.String),
  }),
  name: "SignInPage",
  props: Schema.Struct({
    fromAgent: Schema.Boolean,
  }),
}).make({
  head: () => [Head.title("Sign in")],
  init: () => ({
    email: "",
    errorCode: null,
    mode: "sign-in" as const,
    password: Redacted.make(""),
  }),
  update: {
    ClickedSocial: ($, { provider }) =>
      $.evolve({ errorCode: null }).run(
        SignInWithProvider.make({
          fromAgent: $.props.fromAgent,
          provider,
        }).pipe(
          Command.map((outcome) => SignInMessage.CompletedSocial({ outcome }))
        )
      ),
    CompletedPassword: ($, { outcome }) =>
      ActionOutcome.match(outcome, {
        Failed: ({ code }) => $.evolve({ errorCode: code }),
        Succeeded: () =>
          $.props.fromAgent
            ? $.evolve({ errorCode: null, password: Redacted.make("") })
            : $.evolve({ errorCode: null, password: Redacted.make("") }).run(
                AppNavigation.Agents.push().pipe(Command.asNoop)
              ),
      }),
    CompletedSocial: ($, { outcome }) =>
      ActionOutcome.match(outcome, {
        Failed: ({ code }) => $.evolve({ errorCode: code }),
        Succeeded: () => $.evolve({ errorCode: null }),
      }),
    SubmittedForm: ($) =>
      $.evolve({ errorCode: null }).run(
        SignInWithPassword.make({
          email: $.model.email,
          mode: $.model.mode,
          password: $.model.password,
        }).pipe(
          Command.map((outcome) => SignInMessage.CompletedPassword({ outcome }))
        )
      ),
    ToggledMode: ($) =>
      $.evolve({
        errorCode: null,
        mode: (mode) => (mode === "create" ? "sign-in" : "create"),
      }),
    UpdatedEmail: ($, { email }) => $.evolve({ email }),
    UpdatedPassword: ($, { password }) => $.evolve({ password }),
  },
  view: (h, model) => {
    const busy =
      h.isRunning(SignInWithPassword) || h.isRunning(SignInWithProvider);

    const createMode = model.mode === "create";

    return h.div(
      Wordmark(h),
      Card(h).children(
        CardHeader(h).children(
          CardTitle(h).children(
            createMode ? "Create your account" : "Sign in to Gloups"
          ),
          CardDescription(h).children(
            h.props.fromAgent
              ? "An assistant asked to connect to your Gloups. Sign in first, then choose what it may do."
              : "Use the account you have in the Gloups app."
          )
        ),
        CardContent(h)
          .class("grid gap-5")
          .children(
            SOCIAL_PROVIDERS.length > 0
              ? h.div
                  .class("grid gap-5")
                  .children(
                    h.div
                      .class("grid gap-3")
                      .children(
                        Arr.map(SOCIAL_PROVIDERS, (provider) =>
                          h.button
                            .key(provider)
                            .class(buttonClass("outline"))
                            .attr("type", "button")
                            .disabled(busy)
                            .on(
                              "click",
                              SignInMessage.ClickedSocial({ provider })
                            )
                            .children(
                              `Continue with ${PROVIDER_NAMES[provider]}`
                            )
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
                  )
              : null,
            // The fields have no name on purpose: before the script runs, Enter
            // would put named ones, password included, in the address.
            h.form
              .class("grid gap-4")
              .on("submit", SignInMessage.SubmittedForm())
              .children(
                h.div.class("grid gap-2").children(
                  h.label
                    .class("text-sm font-medium leading-none")
                    .attr("for", "email")
                    .children("Email"),
                  h.input
                    .class(InputClass)
                    .attrs({
                      autocomplete: "email",
                      id: "email",
                      required: "",
                      type: "email",
                    })
                    .value(model.email)
                    .disabled(busy)
                    .on("input", ({ value }) =>
                      SignInMessage.UpdatedEmail({ email: value })
                    )
                ),
                h.div.class("grid gap-2").children(
                  h.label
                    .class("text-sm font-medium leading-none")
                    .attr("for", "password")
                    .children("Password"),
                  h.input
                    .class(InputClass)
                    .attrs({
                      autocomplete: createMode
                        ? "new-password"
                        : "current-password",
                      id: "password",
                      maxlength: String(PASSWORD_MAX_LENGTH),
                      minlength: String(PASSWORD_MIN_LENGTH),
                      required: "",
                      type: "password",
                    })
                    .value(Redacted.value(model.password))
                    .disabled(busy)
                    .on("input", ({ value }) =>
                      SignInMessage.UpdatedPassword({
                        password: Redacted.make(value),
                      })
                    )
                ),
                model.errorCode === null
                  ? null
                  : h.p
                      .class("text-destructive text-sm")
                      .attr("role", "alert")
                      .children(messageFor(model.errorCode)),
                h.button
                  .class(buttonClass("default"))
                  .attr("type", "submit")
                  .disabled(busy)
                  .children(createMode ? "Create account" : "Sign in")
              )
          ),
        CardFooter(h)
          .class("text-muted-foreground justify-center text-sm")
          .children(
            createMode ? "Already have an account?" : "New to Gloups?",
            h.button
              .class(buttonClass("link", "default", "h-auto px-0"))
              .attr("type", "button")
              .on("click", SignInMessage.ToggledMode())
              .children(createMode ? "Sign in" : "Create an account")
          )
      )
    );
  },
});

export const SignInPage = SignInPageBase.pipe(
  Component.provide(
    Layer.mergeAll(SignInWithPassword.layer, SignInWithProvider.layer)
  )
);
