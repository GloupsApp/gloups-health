import { Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Separator,
  SparklesIcon,
  Wordmark,
  buttonClass,
} from "../components/ui";
import { DisconnectAgent } from "../lib/api/disconnect-agent";
import { GetConnectedAgents } from "../lib/api/get-connected-agents";
import type { ConnectedAgent } from "../lib/api/shared";
import { ActionOutcome, WebApiHttpLayer } from "../lib/api/shared";
import { SignOut } from "../lib/api/sign-out";
import { API_URL } from "../lib/config";
import { failureCode, messageFor } from "../lib/messages";
import { SCOPE_COPY } from "../lib/scopes";
import { AppRoute } from "../routes";

const AppNavigation = Router.navigable(AppRoute);

const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** Where an assistant says it lives, as a host, so a look-alike name cannot hide it. */
const hostOf = (uri: string | null) => {
  if (uri === null) {
    return null;
  }

  try {
    return new URL(uri).host;
  } catch {
    return null;
  }
};

const isBrowser = () => typeof window !== "undefined";

const AgentsMessage = UiSchema.TaggedEnum({
  CancelledDisconnect: {},
  ClickedSignOut: {},
  CompletedDisconnect: { outcome: ActionOutcome },
  CompletedSignOut: { outcome: ActionOutcome },
  ConfirmedDisconnect: { clientId: Schema.String },
  RequestedDisconnect: { clientId: Schema.String },
});

const AgentsPageBase = Html.component({
  message: AgentsMessage,
  model: Schema.Struct({
    askingClientId: Schema.NullOr(Schema.String),
    disconnectErrorCode: Schema.NullOr(Schema.String),
  }),
  name: "AgentsPage",
  queries: {
    agents: {
      args: () => (isBrowser() ? {} : undefined),
      query: GetConnectedAgents,
    },
  },
}).make({
  head: () => [Head.title("Connected assistants")],
  init: () => ({
    askingClientId: null,
    disconnectErrorCode: null,
  }),
  update: {
    CancelledDisconnect: ($) => $.evolve({ askingClientId: null }),
    ClickedSignOut: ($) =>
      $.run(
        SignOut.make({}).pipe(
          Command.map((outcome) => AgentsMessage.CompletedSignOut({ outcome }))
        )
      ),
    CompletedDisconnect: ($, { outcome }) =>
      ActionOutcome.match(outcome, {
        Failed: ({ code }) =>
          $.evolve({ askingClientId: null, disconnectErrorCode: code }),
        Succeeded: () =>
          $.evolve({ askingClientId: null, disconnectErrorCode: null }),
      }),
    CompletedSignOut: ($, { outcome }) =>
      ActionOutcome.match(outcome, {
        Failed: ({ code }) => $.evolve({ disconnectErrorCode: code }),
        Succeeded: () =>
          $.evolve({ askingClientId: null, disconnectErrorCode: null }).run(
            AppNavigation.SignIn.push().pipe(Command.asNoop)
          ),
      }),
    ConfirmedDisconnect: ($, { clientId }) =>
      $.evolve({ disconnectErrorCode: null }).run(
        DisconnectAgent.make({ clientId }).pipe(
          Command.map((outcome) =>
            AgentsMessage.CompletedDisconnect({ outcome })
          )
        )
      ),
    RequestedDisconnect: ($, { clientId }) =>
      $.evolve({ askingClientId: clientId }),
  },
  view: (h, model) => {
    const { agents } = h.queries;
    const busy = h.isRunning(DisconnectAgent);
    const refused = failureCode(agents);

    if (refused === "SIGNED_OUT") {
      return h.div(
        Wordmark(h),
        Card(h).children(
          CardHeader(h).children(
            CardTitle(h).children("Connected assistants"),
            CardDescription(h).children(messageFor(refused))
          ),
          CardContent(h).children(
            h.a
              .class(buttonClass("default", "default", "w-full"))
              .attr("href", AppRoute.SignIn.href())
              .children("Sign in")
          )
        )
      );
    }

    const renderRow = (agent: ConnectedAgent) => {
      const host = hostOf(agent.uri);
      const asking = model.askingClientId === agent.clientId;
      const connectedLabel = `connected ${DAY.format(Date.parse(agent.connectedAt))}`;

      return h.li
        .key(agent.clientId)
        .class("flex items-start gap-3 py-4")
        .children(
          h.span
            .class(
              "bg-secondary mt-0.5 grid size-9 shrink-0 place-content-center rounded-xl"
            )
            .children(SparklesIcon(h)),
          h.span.class("grid flex-1 gap-1").children(
            h.span.class("font-medium").children(agent.name),
            h.span
              .class("text-muted-foreground text-sm")
              .children(
                [host, connectedLabel]
                  .filter((part): part is string => part !== null)
                  .join(" · ")
              ),
            h.span
              .class("text-muted-foreground text-sm")
              .children(
                agent.scopes.map((scope) => SCOPE_COPY[scope].title).join(", ")
              ),
            asking
              ? h.span.class("mt-2 flex flex-wrap items-center gap-2").children(
                  h.span
                    .class("basis-full text-sm")
                    .children("It loses access at once."),
                  h.button
                    .class(buttonClass("destructive", "sm"))
                    .attr("type", "button")
                    .disabled(busy)
                    .on(
                      "click",
                      AgentsMessage.ConfirmedDisconnect({
                        clientId: agent.clientId,
                      })
                    )
                    .children("Disconnect"),
                  h.button
                    .class(buttonClass("ghost", "sm"))
                    .attr("type", "button")
                    .disabled(busy)
                    .on("click", AgentsMessage.CancelledDisconnect())
                    .children("Keep")
                )
              : null
          ),
          asking
            ? null
            : h.button
                .class(buttonClass("outline", "sm"))
                .attr("type", "button")
                .disabled(busy)
                .on(
                  "click",
                  AgentsMessage.RequestedDisconnect({
                    clientId: agent.clientId,
                  })
                )
                .children("Disconnect")
        );
    };

    return h.div(
      Wordmark(h),
      Card(h).children(
        CardHeader(h).children(
          CardTitle(h).children("Connected assistants"),
          CardDescription(h).children(
            "The AI assistants you let into your Gloups. Each one reaches only what you allowed, and never your email."
          )
        ),
        CardContent(h)
          .class("grid gap-4")
          .children(
            AsyncResult.isInitial(agents)
              ? h.p.class("text-muted-foreground text-sm").children("Loading…")
              : null,
            refused === null
              ? null
              : h.p
                  .class("text-destructive text-sm")
                  .attr("role", "alert")
                  .children(messageFor(refused)),
            model.disconnectErrorCode === null
              ? null
              : h.p
                  .class("text-destructive text-sm")
                  .attr("role", "alert")
                  .children(messageFor(model.disconnectErrorCode)),
            AsyncResult.isSuccess(agents) && agents.value.length === 0
              ? h.div
                  .class("grid gap-2 text-sm")
                  .children(
                    h.p
                      .class("text-muted-foreground")
                      .children(
                        "No assistant yet. In your assistant, add a connector with this address. It will send you here to sign in and choose what it may do."
                      ),
                    h.code
                      .class(
                        "bg-secondary rounded-xl px-3 py-2 break-all select-all"
                      )
                      .children(`${API_URL}/mcp`)
                  )
              : null,
            AsyncResult.isSuccess(agents) && agents.value.length > 0
              ? h.ul
                  .class("divide-border divide-y")
                  .children(agents.value.map(renderRow))
              : null
          ),
        Separator(h),
        CardFooter(h)
          .class("text-muted-foreground justify-between text-sm")
          .children(
            "Disconnecting ends its access at once.",
            h.button
              .class(buttonClass("link", "default", "h-auto px-0"))
              .attr("type", "button")
              .on("click", AgentsMessage.ClickedSignOut())
              .children("Sign out")
          )
      )
    );
  },
});

export const AgentsPage = AgentsPageBase.pipe(
  Component.provide(
    Layer.mergeAll(
      GetConnectedAgents.layer,
      DisconnectAgent.layer,
      SignOut.layer
    ).pipe(Layer.provide(WebApiHttpLayer))
  )
);
