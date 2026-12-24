import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";
import * as Alert from "@effect/ui-native/kit/Alert";
import * as Native from "@effect/ui-native/Native";
import { type AgentScope, ConnectedAgent } from "@gloups/contracts";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Url from "effect/http/Url";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";
import * as Command from "effect/ui/Command";
import * as Component from "effect/ui/Component";
import * as Query from "effect/ui/Query";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { DisconnectAgent } from "#agents/commands";
import { ConnectedAgents } from "#agents/queries/ConnectedAgents";
import { Ambient } from "#ambient/components/Ambient";
import { dateFormat } from "#i18n/format";
import { t } from "#i18n/index";
import { Group } from "#kit/Group";
import { Icon } from "#kit/Icon";
import { Intro } from "#kit/Intro";
import { Scroll } from "#kit/Scroll";
import { Sheet } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";
import { Session, SessionMessage } from "#session/components/Session";

import { expo } from "../../../app.json";

const Message = UiSchema.TaggedEnum({
  PressedClose: {},
  PressedRetry: {},
  /** The server ended the session. */
  Refused: {},
  PressedDisconnect: { agent: ConnectedAgent },
  Answered: { agent: ConnectedAgent, leaves: Schema.Boolean },
  Disconnected: {},
  NotDisconnected: { name: Schema.String },
});
type Message = typeof Message.Type;

const AskAgain = Command.make("AgentsPage.askAgain", {}, () =>
  ConnectedAgents.pipe(Query.invalidate, Effect.as(Component.noop))
);

/** A scope's colon would read as a part of the key. */
const SCOPES = {
  "body:read": "bodyRead",
  "body:write": "bodyWrite",
  "meals:read": "mealsRead",
  "meals:write": "mealsWrite",
  "plan:read": "planRead",
  "plan:write": "planWrite",
} as const satisfies Record<AgentScope, string>;

/**
 * Where it says it lives, as a host: a look-alike name cannot hide that. Empty
 * when it does not say, or says something else than an address.
 */
const hostOf = (uri: string | null): string =>
  Url.fromString(uri ?? "").pipe(
    Result.map(({ host }) => host),
    Result.getOrElse(() => "")
  );

const Row = (
  h: Look<Message>,
  {
    agent,
    index,
    leaving,
  }: {
    readonly agent: ConnectedAgent;
    readonly index: number;
    /** The one on its way out. */
    readonly leaving: string | null;
  }
) => {
  const { hairline, language, locale, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const about = [
    hostOf(agent.uri),
    t(language, "account.agents.connectedOn", {
      date: dateFormat(
        { day: "numeric", month: "long", year: "numeric" },
        locale
      ).format(DateTime.toEpochMillis(agent.connectedAt)),
    }),
  ];

  return h.view
    .key(agent.clientId)
    .style({
      alignItems: "flex-start",
      borderTopColor: color.line,
      borderTopWidth: index === 0 ? 0 : hairline,
      flexDirection: "row",
      gap: space.md,
      padding: space.lg,
    })
    .children(
      h.view
        .style({
          alignItems: "center",
          backgroundColor: color.surface,
          borderRadius: 8,
          height: 30,
          justifyContent: "center",
          width: 30,
        })
        .children(
          Icon({ color: color.inkOnSurface, name: "sparkles", size: 18 })
        ),
      h.view.style({ flex: 1, gap: 4 }).children(
        Text(h, "bodyStrong").children(agent.name),
        Text(h, "caption", "inkSecondary").children(
          Arr.join(Arr.filter(about, Str.isNonEmpty), " · ")
        ),
        Text(h, "caption", "inkSecondary").children(
          Arr.join(
            Arr.map(agent.scopes, (scope) =>
              t(language, `account.agents.scopes.${SCOPES[scope]}`)
            ),
            ", "
          )
        ),
        Tap(h, {
          disabled: leaving !== null,
          id: agent.clientId,
          onPress: Message.PressedDisconnect({ agent }),
        })
          .prop(
            "accessibilityLabel",
            t(language, "account.agents.disconnectName", { name: agent.name })
          )
          .style({
            alignItems: "flex-start",
            justifyContent: "center",
            minHeight: 44,
          })
          .children(
            leaving === agent.clientId
              ? ActivityIndicator(h, { props: { color: color.danger } })
              : Text(h, "body", "danger").children(
                  t(language, "account.agents.disconnect")
                )
          )
      )
    );
};

/** How to connect the first one. */
const NoAgent = (h: Look<Message>) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);

  return Group(h)
    .style({ gap: space.sm, padding: space.lg })
    .children(
      Text(h, "bodyStrong").children(t(language, "account.agents.emptyTitle")),
      Text(h, "body", "inkSecondary").children(
        t(language, "account.agents.emptyBody")
      ),
      Text(h, "bodyStrong", "accentText")
        .prop("selectable", true)
        .children(`${expo.extra.apiUrl}/mcp`)
    );
};

const NotRead = (h: Look<Message>) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);

  return h.view.style({ gap: space.sm, paddingHorizontal: space.xs }).children(
    Text(h, "body", "danger")
      .prop("accessibilityLiveRegion", "polite")
      .children(t(language, "account.agents.loadFailed")),
    Tap(h, { id: "retry", onPress: Message.PressedRetry() })
      .prop("accessibilityLabel", t(language, "common.retry"))
      .style({ justifyContent: "center", minHeight: 44 })
      .children(
        Text(h, "body", "accentText").children(t(language, "common.retry"))
      )
  );
};

/** The assistants someone let into their account, and the way to end it. */
export const AgentsPage = Native.component({
  name: "AgentsPage",
  model: Schema.Struct({ leaving: Schema.NullOr(Schema.String) }),
  message: Message,
  queries: {
    agents: {
      query: ConnectedAgents,
      args: () => ({}),
      onChange: (result) =>
        AsyncResult.isFailure(result) &&
        result.pipe(
          AsyncResult.error,
          Option.exists(Predicate.isTagged("SignedOut"))
        )
          ? Message.Refused()
          : undefined,
    },
  },
  reads: { app: Ambient },
}).make({
  init: () => ({ leaving: null }),
  update: {
    Answered: ($, { agent: { clientId, name }, leaves }) =>
      leaves
        ? $.evolve({ leaving: clientId }).run(
            DisconnectAgent.make({ params: { clientId } }).pipe(
              Command.match({
                onFailure: () => Message.NotDisconnected({ name }),
                onSuccess: () => Message.Disconnected(),
              })
            )
          )
        : $.model,
    Disconnected: ($) => $.evolve({ leaving: null }),
    NotDisconnected: ($, { name }) => {
      const { language } = $.reads.app;

      return $.evolve({ leaving: null }).run(
        Alert.Alert.make({
          message: t(language, "account.agents.failedBody", { name }),
          title: t(language, "account.agents.failedTitle"),
        }).pipe(Command.asNoop)
      );
    },
    PressedClose: ($) => $.run(Router.Back.make({}).pipe(Command.asNoop)),
    PressedDisconnect: ($, { agent }) => {
      const { language } = $.reads.app;

      return $.run(
        Alert.Alert.make({
          buttons: [
            {
              id: "cancel",
              style: "cancel",
              text: t(language, "common.cancel"),
            },
            {
              id: "disconnect",
              style: "destructive",
              text: t(language, "account.agents.disconnect"),
            },
          ],
          message: t(language, "account.agents.disconnectBody"),
          title: t(language, "account.agents.disconnectTitle", {
            name: agent.name,
          }),
        }).pipe(
          Command.map((pressed) =>
            Message.Answered({
              agent,
              leaves: Result.getOrUndefined(pressed) === "disconnect",
            })
          )
        )
      );
    },
    PressedRetry: ($) => $.run(AskAgain.make()),
    Refused: ($) => $.send(Session, SessionMessage.Left({ why: "refused" })),
  },
  view: (h, { leaving }) => {
    const { language, scheme } = h.reads.app;
    const { color, space } = theme(scheme);

    return Sheet(h, {
      children: Scroll(h, { sheet: true }).children(
        h.view.style({ gap: space.xl, paddingTop: space.xs }).children(
          Intro(h, {
            title: t(language, "account.agents.title"),
            words: t(language, "account.agents.intro"),
          }),
          AsyncResult.match(h.queries.agents, {
            onFailure: () => NotRead(h),
            onInitial: () =>
              ActivityIndicator(h, { props: { color: color.accent } }),
            onSuccess: ({ value }) =>
              Arr.isReadonlyArrayEmpty(value)
                ? NoAgent(h)
                : Group(h).children(
                    Arr.map(value, (agent, index) =>
                      Row(h, { agent, index, leaving })
                    )
                  ),
          }),
          Text(h, "caption", "inkSecondary")
            .style({ paddingHorizontal: space.lg })
            .children(t(language, "account.agents.footnote"))
        )
      ),
      done: true,
      onClose: Message.PressedClose(),
    });
  },
});
