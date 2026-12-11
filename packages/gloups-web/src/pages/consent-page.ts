import type { AgentScope } from "@gloups/contracts";
import { agentScopeSchema } from "@gloups/contracts";
import { Array as Arr, Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import {
  buttonClass,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  EyeIcon,
  PencilIcon,
  Wordmark,
} from "../components/ui";
import { DecideConsent } from "../lib/api/decide-consent";
import { GetPublicClient } from "../lib/api/get-public-client";
import { ActionOutcome, hostOf, isBrowser } from "../lib/api/shared";
import { failureCode, messageFor } from "../lib/messages";
import { grantedScope, requestedScopes, SCOPE_COPY } from "../lib/scopes";

const ConsentMessage = UiSchema.TaggedEnum({
  ClickedAllow: {},
  ClickedDeny: {},
  CompletedDecision: { outcome: ActionOutcome },
  ToggledScope: { checked: Schema.Boolean, scope: agentScopeSchema },
});

const ConsentPageBase = Html.component({
  message: ConsentMessage,
  model: Schema.Struct({
    decided: Schema.Boolean,
    errorCode: Schema.NullOr(Schema.String),
    kept: Schema.Array(agentScopeSchema),
  }),
  name: "ConsentPage",
  props: Schema.Struct({
    clientId: Schema.String,
    scope: Schema.NullOr(Schema.String),
  }),
  queries: {
    client: {
      args: ({ props }) =>
        isBrowser() && props.clientId !== ""
          ? { clientId: props.clientId }
          : undefined,
      query: GetPublicClient,
    },
  },
}).make({
  head: () => [Head.title("Connect an assistant")],
  init: ($) => ({
    decided: false,
    errorCode: null,
    kept: [...requestedScopes($.props.scope)],
  }),
  update: {
    ClickedAllow: ($) =>
      $.evolve({ errorCode: null }).run(
        DecideConsent.make({
          accept: true,
          scope: grantedScope($.model.kept, $.props.scope),
        }).pipe(
          Command.map((outcome) =>
            ConsentMessage.CompletedDecision({ outcome })
          )
        )
      ),
    ClickedDeny: ($) =>
      $.evolve({ errorCode: null }).run(
        DecideConsent.make({ accept: false, scope: null }).pipe(
          Command.map((outcome) =>
            ConsentMessage.CompletedDecision({ outcome })
          )
        )
      ),
    CompletedDecision: ($, { outcome }) =>
      ActionOutcome.match(outcome, {
        Failed: ({ code }) => $.evolve({ decided: false, errorCode: code }),
        Succeeded: () => $.evolve({ decided: true, errorCode: null }),
      }),
    ToggledScope: ($, { checked, scope }) => {
      const asked = requestedScopes($.props.scope);

      return $.evolve({
        kept: (current) =>
          checked
            ? Arr.filter(asked, (s) => s === scope || current.includes(s))
            : Arr.filter(current, (s) => s !== scope),
      });
    },
  },
  view: (h, model) => {
    if (h.props.clientId === "") {
      return h.div(
        Wordmark(h),
        Card(h).children(
          CardHeader(h).children(
            CardTitle(h).children("Nothing to connect"),
            CardDescription(h).children(
              "Open this page from the assistant you want to connect."
            )
          )
        )
      );
    }

    const asked = requestedScopes(h.props.scope);
    const { client } = h.queries;

    // Nothing can be allowed before the server has said who is asking.
    if (!AsyncResult.isSuccess(client)) {
      const refused = failureCode(client);

      return h.div(
        Wordmark(h),
        Card(h).children(
          CardHeader(h).children(
            CardTitle(h).children("Connect an assistant"),
            refused === null
              ? CardDescription(h).children("Loading…")
              : h.p
                  .class("text-destructive text-sm")
                  .attr("role", "alert")
                  .children(messageFor(refused))
          )
        )
      );
    }

    const name = client.value.client_name ?? "An assistant";
    const host = hostOf(client.value.client_uri);

    if (asked.length === 0) {
      return h.div(
        Wordmark(h),
        Card(h).children(
          CardHeader(h).children(
            CardTitle(h).children("Nothing to allow"),
            CardDescription(h).children(
              `${name} asked for no permission Gloups knows. Go back to it and connect again.`
            )
          )
        )
      );
    }

    const busy = h.isRunning(DecideConsent) || model.decided;

    return h.div(
      Wordmark(h),
      Card(h).children(
        CardHeader(h).children(
          CardTitle(h).children(`${name} wants to connect to your Gloups`),
          CardDescription(h).children(
            `${
              host === null
                ? "It did not say where it comes from."
                : `It says it comes from ${host}.`
            } Only allow it if you trust it with your food and weight data.`
          )
        ),
        CardContent(h)
          .class("grid gap-5")
          .children(
            h.fieldset
              .class("grid gap-3")
              .disabled(busy)
              .children(
                h.legend
                  .class("mb-1 text-sm font-medium")
                  .children("It asks to"),
                Arr.map(asked, (scopeName: AgentScope) => {
                  const copy = SCOPE_COPY[scopeName];
                  const isChecked = model.kept.includes(scopeName);

                  return h.label
                    .key(scopeName)
                    .attr("for", scopeName)
                    .class(
                      "border-border bg-background flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 text-sm font-normal"
                    )
                    .children(
                      h.input
                        .attrs({ id: scopeName, type: "checkbox" })
                        .class("accent-primary mt-0.5 size-4 rounded")
                        .checked(isChecked)
                        .on("change", () =>
                          ConsentMessage.ToggledScope({
                            checked: !isChecked,
                            scope: scopeName,
                          })
                        ),
                      h.span
                        .class("grid gap-1")
                        .children(
                          h.span
                            .class("flex items-center gap-1.5 font-medium")
                            .children(
                              copy.writes ? PencilIcon(h) : EyeIcon(h),
                              copy.title
                            ),
                          h.span
                            .class("text-muted-foreground")
                            .children(copy.detail)
                        )
                    );
                })
              ),
            h.p
              .class("text-muted-foreground text-xs leading-relaxed")
              .children(
                `What you allow leaves Gloups for ${name} and the AI service behind it, which handles it under its own terms. Gloups never shares your email, and you can disconnect it at any time from my.gloups.app/agents or the app.`
              ),
            model.errorCode === null
              ? null
              : h.p
                  .class("text-destructive text-sm")
                  .attr("role", "alert")
                  .children(messageFor(model.errorCode))
          ),
        CardFooter(h)
          .class("flex-col-reverse gap-3 sm:flex-row")
          .children(
            h.button
              .class(buttonClass("outline", "default", "w-full sm:flex-1"))
              .attr("type", "button")
              .disabled(busy)
              .on("click", ConsentMessage.ClickedDeny())
              .children("Don’t allow"),
            h.button
              .class(buttonClass("default", "default", "w-full sm:flex-1"))
              .attr("type", "button")
              .disabled(busy || model.kept.length === 0)
              .on("click", ConsentMessage.ClickedAllow())
              .children("Allow")
          )
      )
    );
  },
});

export const ConsentPage = ConsentPageBase.pipe(
  Component.provide(Layer.mergeAll(GetPublicClient.layer, DecideConsent.layer))
);
