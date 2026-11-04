import type {
  BriefRequest,
  BriefView,
  InferenceContext,
} from "@gloups/contracts";
import { AccountApiError } from "@gloups/contracts/client";
import { GloupsCard, gloupsThemes } from "@gloups/ui";
import { randomUUID } from "expo-crypto";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { StyleSheet, Text, useColorScheme } from "react-native";

import { SessionRetiredError } from "./auth-client";
import { openCompanionSession } from "./companion-client";
import type { CompanionClient } from "./companion-client";
import {
  ContextAction,
  factLabels,
  InferenceObservation,
} from "./inference-context-details";
import { SyntheticConversation } from "./synthetic-conversation";
import { useCompanionRead } from "./use-companion-read";

type ReadyBrief = Extract<BriefView, { state: "ready" }>;

type CommandState =
  | { kind: "sending" | "uncertain"; request: BriefRequest }
  | { kind: "received"; view: BriefView };

const styles = StyleSheet.create({
  card: { gap: 12, padding: 16 },
  heading: { fontSize: 16, fontWeight: "600" },
});

const messages = {
  account_limit: "You’ve reached your synthetic brief limit for today.",
  disabled: "Brief generation is paused. You can keep using your diary.",
  empty:
    "Use the preview below to see the dated records available for a brief.",
  failed: "The synthetic brief could not be prepared.",
  global_limit: "The synthetic inference budget has been reached.",
  insufficient: "There are too few source records for a brief on this date.",
  interrupted: "The previous request was interrupted.",
  outdated:
    "This brief is outdated. Its records or sharing permission changed.",
  pending: "Your synthetic brief is being prepared.",
  permission_required:
    "Allow companion data sharing in Settings to generate a brief.",
  storage_required:
    "Allow health record storage in Settings to generate a brief.",
} satisfies Record<Exclude<BriefView["state"], "ready">, string>;

const generationLabels: Partial<Record<BriefView["state"], string>> = {
  empty: "Generate synthetic brief",
  outdated: "Refresh synthetic brief",
};

const BriefContents = ({ brief }: { brief: ReadyBrief }) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  return (
    <>
      {brief.observations.map((observation) => (
        <InferenceObservation
          key={observation.kind}
          observation={observation}
          usage="brief"
        />
      ))}
      {brief.missing.length > 0 && (
        <Text style={{ color: theme.muted }}>
          Missing records ·{" "}
          {brief.missing.map((kind) => factLabels[kind]).join(", ")}
        </Text>
      )}
      {brief.action === "record_tomorrow_check_in" && (
        <Text style={{ color: theme.ink }}>
          Suggested action · Take a moment to record how you feel tomorrow.
        </Text>
      )}
    </>
  );
};

const useGenerateBrief = (accountId: string, refresh: () => void) => {
  const [command, setCommand] = useState<CommandState>();
  const active = useRef<AbortController | null>(null);
  const inFlight = useRef(false);

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      active.current = controller;

      return () => {
        controller.abort();
        active.current = null;
      };
    }, [])
  );

  const send = async (request: BriefRequest) => {
    const signal = active.current?.signal;

    if (signal === undefined || signal.aborted || inFlight.current) {
      return;
    }

    inFlight.current = true;
    setCommand({ kind: "sending", request });

    try {
      const { assertCurrent, client } = await openCompanionSession(
        accountId,
        signal
      );

      const view = await client.generateBrief(request, signal);
      await assertCurrent();
      signal.throwIfAborted();
      inFlight.current = false;
      setCommand({ kind: "received", view });
    } catch (error) {
      inFlight.current = false;

      if (signal.aborted) {
        return;
      }

      if (
        error instanceof SessionRetiredError ||
        (error instanceof AccountApiError && error.status === 401)
      ) {
        refresh();
      }

      setCommand({ kind: "uncertain", request });
    }
  };

  return { command, reset: () => setCommand(undefined), send };
};

const BriefStatus = ({
  contextNeedsReload,
  view,
  generate,
  reload,
  reloadContext,
}: {
  contextNeedsReload: boolean;
  view: BriefView;
  generate: (() => void) | null;
  reload: () => void;
  reloadContext: () => void;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  if (view.state === "ready") {
    return (
      <>
        {view.replacesRequestId !== undefined && (
          <Text style={{ color: theme.muted }}>
            Refreshed from an earlier brief for this date.
          </Text>
        )}
        <BriefContents brief={view} />
      </>
    );
  }

  if (view.state === "empty" && generate === null) {
    return null;
  }

  return (
    <>
      <Text accessibilityLiveRegion="polite" style={{ color: theme.muted }}>
        {messages[view.state]}
      </Text>
      {view.state === "insufficient" &&
        view.replacesRequestId !== undefined && (
          <Text style={{ color: theme.muted }}>
            Refreshed from an earlier brief for this date.
          </Text>
        )}
      {view.state === "pending" && (
        <ContextAction label="Check brief status" onPress={reload} />
      )}
      {contextNeedsReload && (
        <ContextAction label="Load current context" onPress={reloadContext} />
      )}
      {view.state !== "pending" && !contextNeedsReload && generate !== null && (
        <ContextAction
          label={generationLabels[view.state] ?? "Try synthetic brief again"}
          onPress={generate}
        />
      )}
    </>
  );
};

const BriefConversation = ({
  accountId,
  refreshAccount,
  revision,
  view,
}: {
  accountId: string;
  refreshAccount: () => void;
  revision: string | null;
  view: BriefView | null;
}) => {
  const [open, setOpen] = useState(false);

  const current =
    (view?.state === "ready" || view?.state === "insufficient") &&
    view.contextRevision === revision;

  const previous = view?.state === "outdated";
  const briefRequestId = current || previous ? view.requestId : undefined;

  if (briefRequestId === undefined) {
    return null;
  }

  const openLabel = previous
    ? "Open prior conversation"
    : "Open saved conversation";

  return (
    <>
      <ContextAction
        expanded={open}
        label={open ? "Close saved conversation" : openLabel}
        onPress={() => setOpen(!open)}
      />
      {open && (
        <SyntheticConversation
          accountId={accountId}
          briefRequestId={briefRequestId}
          key={briefRequestId}
          refreshAccount={refreshAccount}
        />
      )}
    </>
  );
};

const viewForPreview = (
  view: BriefView | null,
  revision: string | null
): BriefView | null =>
  (view?.state === "ready" || view?.state === "insufficient") &&
  view.contextRevision !== revision
    ? { requestId: view.requestId, state: "outdated" }
    : view;

const BriefRequestFeedback = ({
  command,
  send,
}: {
  command: CommandState | undefined;
  send: (request: BriefRequest) => Promise<void>;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  if (command?.kind === "sending") {
    return (
      <Text style={{ color: theme.muted }}>Preparing synthetic brief…</Text>
    );
  }

  if (command?.kind !== "uncertain") {
    return null;
  }

  return (
    <>
      <Text style={{ color: theme.muted }}>
        The brief request could not be confirmed.
      </Text>
      <ContextAction
        label="Retry brief request"
        onPress={() => {
          void send(command.request);
        }}
      />
    </>
  );
};

export const SyntheticBrief = ({
  accountId,
  context,
  onAuthenticationRequired,
  onReloadContext,
}: {
  accountId: string;
  context: InferenceContext;
  onAuthenticationRequired: () => void;
  onReloadContext: () => void;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const { date, timeZone } = context;
  const revision = context.state === "ready" ? context.revision : null;

  const read = useCallback(
    (client: CompanionClient, signal: AbortSignal) =>
      client.brief({ date, timeZone }, signal),
    [date, timeZone]
  );

  const current = useCompanionRead(
    accountId,
    revision ?? `${date}:${timeZone}:${context.state}`,
    read,
    onAuthenticationRequired
  );

  const { command, reset, send } = useGenerateBrief(
    accountId,
    onAuthenticationRequired
  );

  const loaded = current.state.kind === "ready" ? current.state.value : null;
  const result = command?.kind === "received" ? command.view : loaded;
  const view = viewForPreview(result, revision);

  const contextNeedsReload =
    revision !== null &&
    (view !== result ||
      (command?.kind === "received" && command.view.state === "outdated"));

  const reload = () => {
    reset();
    current.reload();
  };

  const generate =
    revision === null
      ? null
      : () => {
          void send({
            contextRevision: revision,
            date,
            requestId: randomUUID(),
            timeZone,
          });
        };

  return (
    <GloupsCard style={styles.card}>
      <Text
        accessibilityRole="header"
        style={[styles.heading, { color: theme.ink }]}
      >
        Synthetic brief
      </Text>
      <BriefRequestFeedback command={command} send={send} />
      {view !== null &&
        command?.kind !== "sending" &&
        command?.kind !== "uncertain" && (
          <BriefStatus
            contextNeedsReload={contextNeedsReload}
            generate={generate}
            reload={reload}
            reloadContext={onReloadContext}
            view={view}
          />
        )}
      {command === undefined && current.state.kind === "failed" && (
        <ContextAction label="Reload brief" onPress={reload} />
      )}
      <BriefConversation
        accountId={accountId}
        refreshAccount={onAuthenticationRequired}
        revision={revision}
        view={view}
      />
    </GloupsCard>
  );
};
