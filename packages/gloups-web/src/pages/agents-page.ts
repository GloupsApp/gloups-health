import type { ConnectedAgent } from "@gloups/contracts";
import { EdgeApi } from "@gloups/contracts";
import {
  Array as Arr,
  DateTime,
  Effect,
  pipe,
  Predicate,
  Schema,
} from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, UiHttpApi, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";

import { GetConnectedAgents } from "#agents/queries/get-connected-agents";
import { AccountClient } from "#agents/services/account-client";
import {
  buttonClass,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  ErrorText,
  Separator,
  SparklesIcon,
  Wordmark,
} from "#components/ui";
import { hostOf, SCOPE_COPY } from "#domain/agents/scopes";
import { codeOf, messageFor } from "#domain/session/refusal";
import { WebAuth } from "#session/services/web-auth";

import { API_URL } from "../config.ts";
import { AppNavigation } from "../navigation.ts";
import { AppRoute } from "../routes.ts";

export const AgentsMessage = UiSchema.TaggedEnum({
  ClickedConfirm: { clientId: Schema.String, name: Schema.String },
  ClickedDisconnect: { clientId: Schema.String },
  ClickedKeep: {},
  ClickedSignOut: {},
  FailedDisconnectAgent: { code: Schema.String },
  FailedSignOut: { code: Schema.String },
  SucceededDisconnectAgent: { name: Schema.String },
  SucceededSignOut: {},
});

/** Ends one assistant's access at once. */
export class DisconnectAgent extends UiHttpApi.CommandService<DisconnectAgent>()(
  "agents/DisconnectAgent",
  {
    api: EdgeApi,
    client: AccountClient,
    endpoint: "disconnect",
    group: "agents",
    invalidates: () => [GetConnectedAgents],
  }
) {}

/** Signs the web out. The app's own session is untouched. */
export class SignOut extends Command.Service<SignOut>()("session/SignOut", {
  invalidates: () => [GetConnectedAgents],
  success: AgentsMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* makeSignOut() {
      const auth = yield* WebAuth;

      return () =>
        auth.signOut.pipe(
          Effect.match({
            onFailure: ({ code }) => AgentsMessage.FailedSignOut({ code }),
            onSuccess: () => AgentsMessage.SucceededSignOut(),
          })
        );
    })
  );
}

const ConfirmButton = Html.ref("AgentsPage.confirm", "button");
const AskedButton = Html.ref("AgentsPage.asked", "button");
const Notice = Html.ref("AgentsPage.notice", "p");
const Problem = Html.ref("AgentsPage.problem", "p");

/** Where the focus goes when the element that had it goes away. */
export const Focus = {
  asked: HtmlCommand.focus(AskedButton, () => Component.noop),
  confirm: HtmlCommand.focus(ConfirmButton, () => Component.noop),
  // The list is read again after a failure, and may not come back: only the
  // words of the failure are sure to stay.
  error: HtmlCommand.focus(Problem, () => Component.noop),
  notice: HtmlCommand.focus(Notice, () => Component.noop),
};

const connectedOn = DateTime.format({
  day: "numeric",
  locale: "en-GB",
  month: "long",
  year: "numeric",
});

export const AgentsPageNoDeps = Html.component({
  message: AgentsMessage,
  model: Schema.Struct({
    /** The assistant last asked about: its button takes the focus back. */
    asked: Schema.NullOr(Schema.String),
    asking: Schema.Boolean,
    /** A disconnect or a sign-out is on its way. */
    busy: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
    notice: Schema.NullOr(Schema.String),
  }),
  name: "AgentsPage",
  queries: { agents: { args: () => ({}), query: GetConnectedAgents } },
  // Back must not bring back the list of someone who has signed out since.
  restore: false,
}).make({
  head: () => [Head.title("Connected assistants")],
  init: () => ({
    asked: null,
    asking: false,
    busy: false,
    error: null,
    notice: null,
  }),
  update: {
    ClickedConfirm: ($, { clientId, name }) =>
      $.model.busy
        ? $.model
        : $.evolve({ busy: true, error: null }).run(
            DisconnectAgent.make({ params: { clientId } }).pipe(
              Command.match({
                onFailure: (failure) =>
                  // Already gone, here or in the app: that is what was asked for.
                  Predicate.isTagged(failure, "AgentNotConnected")
                    ? AgentsMessage.SucceededDisconnectAgent({ name })
                    : AgentsMessage.FailedDisconnectAgent({
                        code: codeOf(failure),
                      }),
                onSuccess: () =>
                  AgentsMessage.SucceededDisconnectAgent({ name }),
              })
            )
          ),
    ClickedDisconnect: ($, { clientId }) =>
      $.model.busy
        ? $.model
        : $.evolve({
            asked: clientId,
            asking: true,
            error: null,
            notice: null,
          }).run(Focus.confirm),
    ClickedKeep: ($) =>
      $.model.busy
        ? $.model
        : $.evolve({ asking: false, error: null }).run(Focus.asked),
    ClickedSignOut: ($) =>
      $.model.busy
        ? $.model
        : $.evolve({ busy: true, error: null }).run(SignOut.make({})),
    FailedDisconnectAgent: ($, { code }) =>
      $.evolve({ busy: false, error: messageFor(code) }).run(Focus.error),
    FailedSignOut: ($, { code }) =>
      $.evolve({ busy: false, error: messageFor(code) }).run(Focus.error),
    SucceededDisconnectAgent: ($, { name }) =>
      $.evolve({
        asked: null,
        asking: false,
        busy: false,
        notice: `${name} is disconnected.`,
      }).run(Focus.notice),
    SucceededSignOut: ($) =>
      $.run(AppNavigation.SignIn.push().pipe(Command.asNoop)),
  },
  view: (h, model) => {
    const waiting = {
      "aria-disabled": model.busy ? "true" : undefined,
      type: "button",
    } as const;

    const renderRow = (agent: ConnectedAgent) => {
      const host = hostOf(agent.uri);
      const last = model.asked === agent.clientId;
      const connected = `connected ${connectedOn(agent.connectedAt)}`;

      const disconnect = h.button
        .class(buttonClass("outline", "sm"))
        .attrs({ ...waiting, "aria-label": `Disconnect ${agent.name}` })
        .on(
          "click",
          AgentsMessage.ClickedDisconnect({ clientId: agent.clientId })
        )
        .children("Disconnect");

      return h.li
        .key(agent.clientId)
        .class("flex items-start gap-3 py-4")
        .children(
          h.span
            .class(
              "bg-secondary mt-0.5 grid size-9 shrink-0 place-content-center rounded-xl"
            )
            .children(SparklesIcon(h)),
          h.div.class("grid flex-1 gap-1").children(
            h.p.class("font-medium").children(agent.name),
            h.p
              .class("text-muted-foreground text-sm")
              .children(host === null ? connected : `${host} · ${connected}`),
            h.p.class("text-muted-foreground text-sm").children(
              Arr.join(
                Arr.map(agent.scopes, (scope) => SCOPE_COPY[scope].title),
                ", "
              )
            ),
            last &&
              model.asking &&
              h.div
                .class("mt-2 flex flex-wrap items-center gap-2")
                .attrs({
                  "aria-label": `Disconnect ${agent.name}?`,
                  role: "group",
                })
                .children(
                  h.p
                    .class("basis-full text-sm")
                    .children("It loses access at once."),
                  h.button
                    .ref(ConfirmButton)
                    .class(buttonClass("destructive", "sm"))
                    .attrs(waiting)
                    .on(
                      "click",
                      AgentsMessage.ClickedConfirm({
                        clientId: agent.clientId,
                        name: agent.name,
                      })
                    )
                    .children("Disconnect"),
                  h.button
                    .class(buttonClass("ghost", "sm"))
                    .attrs(waiting)
                    .on("click", AgentsMessage.ClickedKeep())
                    .children("Keep")
                )
          ),
          !(last && model.asking) &&
            (last ? disconnect.ref(AskedButton) : disconnect)
        );
    };

    const list = AsyncResult.builder(h.queries.agents)
      .onInitial(() =>
        h.p
          .class("text-muted-foreground text-sm")
          .attr("role", "status")
          .children("Loading…")
      )
      .onErrorTag("SignedOut", () =>
        h.div.class("grid gap-4").children(
          h.p
            .class("text-muted-foreground text-sm")
            .children("Sign in to see the assistants you connected."),
          h.a
            .class(buttonClass("default", "default", "w-full"))
            .attr("href", AppRoute.SignIn.href())
            .children("Sign in")
        )
      )
      // What failed first already says why.
      .onError(
        (failure) =>
          model.error === null &&
          ErrorText(h).children(pipe(failure, codeOf, messageFor))
      )
      .onFailure(
        () =>
          model.error === null && ErrorText(h).children(messageFor("UNKNOWN"))
      )
      .onSuccess((agents) =>
        agents.length === 0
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
          : h.ul
              .class("divide-border divide-y")
              .attr("aria-label", "Connected assistants")
              .children(Arr.map(agents, renderRow))
      )
      .render();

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
            model.notice !== null &&
              h.p
                .ref(Notice)
                .class("text-sm")
                .attrs({ role: "status", tabindex: "-1" })
                .children(model.notice),
            model.error !== null &&
              ErrorText(h)
                .ref(Problem)
                .attr("tabindex", "-1")
                .children(model.error),
            list
          ),
        AsyncResult.isSuccess(h.queries.agents) && Separator(h),
        AsyncResult.isSuccess(h.queries.agents) &&
          CardFooter(h)
            .class("text-muted-foreground justify-between text-sm")
            .children(
              "Disconnecting ends its access at once.",
              h.button
                .class(buttonClass("link", "inline"))
                .attrs(waiting)
                .on("click", AgentsMessage.ClickedSignOut())
                .children("Sign out")
            )
      )
    );
  },
});

export const AgentsPage = AgentsPageNoDeps.pipe(
  Component.provide([
    GetConnectedAgents.layer,
    DisconnectAgent.layer,
    SignOut.layer,
  ])
);
