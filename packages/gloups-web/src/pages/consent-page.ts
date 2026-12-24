import { agentScopeSchema } from "@gloups/contracts";
import { Array as Arr, Effect, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import type { View } from "effect/ui";
import {
  Command,
  Component,
  Head,
  Query,
  Subscription,
  UiSchema,
} from "effect/ui";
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
  EyeIcon,
  PencilIcon,
  Wordmark,
} from "#components/ui";
import {
  destinationOf,
  goesElsewhere,
  grantedScope,
  hostOf,
  requestedScopes,
  SCOPE_COPY,
} from "#domain/agents/scopes";
import { messageFor, Refused } from "#domain/session/refusal";
import { PublicClient, WebAuth } from "#session/services/web-auth";

export const ConsentMessage = UiSchema.TaggedEnum({
  CameBack: {},
  ClickedAllow: {},
  ClickedDeny: {},
  FailedDecideConsent: { code: Schema.String },
  SucceededDecideConsent: {},
  ToggledScope: { checked: Schema.Boolean, scope: agentScopeSchema },
});

/** What an agent says about itself, shown before anyone lets it in. */
class GetPublicClient extends Query.Service<GetPublicClient>()(
  "agents/GetPublicClient",
  {
    args: { clientId: Schema.String },
    error: Refused,
    staleTime: "1 minute",
    success: PublicClient,
  }
) {}

const GetPublicClientLive = GetPublicClient.toLayer(
  Effect.gen(function* makeGetPublicClient() {
    const auth = yield* WebAuth;

    return ({ clientId }) => auth.client(clientId);
  })
);

/** Answers the agent. Better Auth sends the browser back to it either way. */
export class DecideConsent extends Command.Service<DecideConsent>()(
  "agents/DecideConsent",
  {
    args: { accept: Schema.Boolean, scope: Schema.NullOr(Schema.String) },
    success: ConsentMessage,
  }
) {}

const DecideConsentLive = DecideConsent.toLayer(
  Effect.gen(function* makeDecideConsent() {
    const auth = yield* WebAuth;

    return ({ accept, scope }) =>
      auth.answer(accept, scope).pipe(
        Effect.match({
          onFailure: ({ code }) => ConsentMessage.FailedDecideConsent({ code }),
          onSuccess: () => ConsentMessage.SucceededDecideConsent(),
        })
      );
  })
);

export const ConsentPageNoDeps = Html.component({
  message: ConsentMessage,
  model: Schema.Struct({
    error: Schema.NullOr(Schema.String),
    kept: Schema.Array(agentScopeSchema),
    phase: Schema.Literals(["asking", "sending", "leaving"]),
  }),
  name: "ConsentPage",
  props: Schema.Struct({
    clientId: Schema.String,
    redirectUri: Schema.NullOr(Schema.String),
    scope: Schema.NullOr(Schema.String),
  }),
  queries: {
    client: {
      args: ({ props: { clientId } }) =>
        clientId === "" ? undefined : { clientId },
      query: GetPublicClient,
    },
  },
}).make({
  head: () => [Head.title("Connect an assistant")],
  init: ($) => ({
    error: null,
    kept: requestedScopes($.props.scope),
    phase: "asking" as const,
  }),
  subscriptions: ({ model }) => [
    model.phase !== "asking" &&
      Subscription.make(
        "came-back",
        WebAuth.cameBack.pipe(Stream.as(ConsentMessage.CameBack()))
      ),
  ],
  update: {
    CameBack: ($) => $.evolve({ phase: "asking" }),
    ClickedAllow: ($) =>
      $.model.phase !== "asking" || $.model.kept.length === 0
        ? $.model
        : $.evolve({ error: null, phase: "sending" }).run(
            DecideConsent.make({
              accept: true,
              scope: grantedScope($.model.kept, $.props.scope),
            })
          ),
    ClickedDeny: ($) =>
      $.model.phase === "asking"
        ? $.evolve({ error: null, phase: "sending" }).run(
            DecideConsent.make({ accept: false, scope: null })
          )
        : $.model,
    FailedDecideConsent: ($, { code }) =>
      $.evolve({ error: messageFor(code), phase: "asking" }),
    SucceededDecideConsent: ($) => $.evolve({ phase: "leaving" }),
    ToggledScope: ($, { checked, scope }) =>
      $.evolve({
        kept: (kept) =>
          Arr.filter(requestedScopes($.props.scope), (asked) =>
            asked === scope ? checked : kept.includes(asked)
          ),
      }),
  },
  view: (h, model) => {
    const page = (
      title: string,
      lead: View.Input<typeof ConsentMessage.Type>,
      ...sections: readonly View.Input<typeof ConsentMessage.Type>[]
    ) =>
      h.div(
        Wordmark(h),
        Card(h).children(
          CardHeader(h).children(CardTitle(h).children(title), lead),
          ...sections
        )
      );

    if (h.props.clientId === "") {
      return page(
        "Nothing to connect",
        CardDescription(h).children(
          "Open this page from the assistant you want to connect."
        )
      );
    }

    // Nothing can be allowed before the server has said who is asking.
    return AsyncResult.builder(h.queries.client)
      .onInitial(() =>
        page(
          "Connect an assistant",
          CardDescription(h).attr("role", "status").children("Loading…")
        )
      )
      .onError(({ code }) =>
        page("Connect an assistant", ErrorText(h).children(messageFor(code)))
      )
      .onFailure(() =>
        page(
          "Connect an assistant",
          ErrorText(h).children(messageFor("UNKNOWN"))
        )
      )
      .onSuccess((client) => {
        const name = client.client_name ?? "An assistant";
        const host = hostOf(client.client_uri);
        const asked = requestedScopes(h.props.scope);
        const destination = destinationOf(h.props.redirectUri);
        const waiting = {
          "aria-disabled": model.phase === "asking" ? undefined : "true",
          type: "button",
        } as const;

        if (destination === null) {
          return page(
            "Nothing to connect",
            CardDescription(h).children(
              `${name} did not say where your access would be sent, so it cannot be connected. Go back to it and connect again.`
            )
          );
        }

        if (asked.length === 0) {
          return page(
            "Nothing to allow",
            CardDescription(h).children(
              `${name} asked for no permission Gloups knows. Go back to it and connect again.`
            )
          );
        }

        return page(
          `${name} wants to connect to your Gloups`,
          CardDescription(h).children(
            `${
              host === null
                ? "It did not say where it comes from."
                : `It says it comes from ${host}.`
            } Only allow it if you trust it with your food and weight data.`
          ),
          CardContent(h)
            .class("grid gap-5")
            .children(
              h.p
                .class("text-sm")
                .children(
                  "Your access will be sent to ",
                  h.strong
                    .class("font-medium wrap-anywhere")
                    .children(destination.host ?? "an app on this device"),
                  "."
                ),
              goesElsewhere({ claimed: host, sentTo: destination.host }) &&
                ErrorText(h).children(
                  "This is not the site it says it comes from. Don’t allow it unless you know that address."
                ),
              h.fieldset
                .class("grid gap-3")
                .disabled(model.phase !== "asking")
                .children(
                  h.legend
                    .class("mb-1 text-sm font-medium")
                    .children("It asks to"),
                  Arr.map(asked, (scope) => {
                    const { detail, title, writes } = SCOPE_COPY[scope];

                    return h.label
                      .key(scope)
                      .class(
                        "border-border bg-background flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 text-sm font-normal"
                      )
                      .children(
                        h.input
                          .attr("type", "checkbox")
                          .class(
                            "accent-primary mt-0.5 size-4 shrink-0 rounded"
                          )
                          .checked(model.kept.includes(scope))
                          .on("change", ({ checked }) =>
                            ConsentMessage.ToggledScope({ checked, scope })
                          ),
                        h.span
                          .class("grid gap-1")
                          .children(
                            h.span
                              .class("flex items-center gap-1.5 font-medium")
                              .children(
                                writes ? PencilIcon(h) : EyeIcon(h),
                                title
                              ),
                            h.span
                              .class("text-muted-foreground")
                              .children(detail)
                          )
                      );
                  })
                ),
              h.p
                .class("text-muted-foreground text-xs leading-relaxed")
                .children(
                  `What you allow leaves Gloups for ${name} and the AI service behind it, which handles it under its own terms. Gloups never shares your email, and you can disconnect it at any time from my.gloups.app/agents or the app.`
                ),
              model.error !== null && ErrorText(h).children(model.error),
              model.phase === "leaving" &&
                h.p
                  .class("text-sm")
                  .attr("role", "status")
                  .children(`Taking you back to ${name}…`)
            ),
          CardFooter(h)
            .class("flex-col-reverse gap-3 sm:flex-row")
            .children(
              h.button
                .class(buttonClass("outline", "default", "w-full sm:flex-1"))
                .attrs(waiting)
                .on("click", ConsentMessage.ClickedDeny())
                .children("Don’t allow"),
              h.button
                .class(buttonClass("default", "default", "w-full sm:flex-1"))
                .attrs(waiting)
                .disabled(model.kept.length === 0)
                .on("click", ConsentMessage.ClickedAllow())
                .children("Allow")
            )
        );
      })
      .render();
  },
});

export const ConsentPage = ConsentPageNoDeps.pipe(
  Component.provide([GetPublicClientLive, DecideConsentLive])
);
