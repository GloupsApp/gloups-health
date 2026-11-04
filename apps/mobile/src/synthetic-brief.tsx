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
import { StyleSheet, Text, useColorScheme, View } from "react-native";

import { SessionRetiredError } from "./auth-client";
import { openCompanionSession } from "./companion-client";
import type { CompanionClient } from "./companion-client";
import {
  ContextAction,
  factLabels,
  SourceDetail,
  units,
} from "./inference-context-details";
import { useCompanionRead } from "./use-companion-read";

type ReadyContext = Extract<InferenceContext, { state: "ready" }>;

type ReadyBrief = Extract<BriefView, { state: "ready" }>;

type CommandState =
  | { kind: "sending" | "uncertain"; request: BriefRequest }
  | { kind: "received"; view: BriefView };

const styles = StyleSheet.create({
  card: { gap: 12, padding: 16 },
  heading: { fontSize: 16, fontWeight: "600" },
  observation: { gap: 4 },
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
    "The records or permission changed. Generate a brief from the current preview.",
  pending: "Your synthetic brief is being prepared.",
  permission_required:
    "Allow companion data sharing in Settings to generate a brief.",
  storage_required:
    "Allow health record storage in Settings to generate a brief.",
} satisfies Record<Exclude<BriefView["state"], "ready">, string>;

const BriefObservation = ({
  observation,
}: {
  observation: ReadyBrief["observations"][number];
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const [expanded, setExpanded] = useState(false);
  const label = factLabels[observation.kind];

  const notes = [
    observation.basis === "observation"
      ? "Self-reported"
      : "From recorded data",
    observation.coverage === "partial" ? "Partial records" : null,
    observation.freshness === "stale" ? "Older import" : null,
    observation.freshness === "unknown" ? "Import time unknown" : null,
    observation.conflicting ? "Sources overlap" : null,
    observation.truncated ? "Additional source records omitted" : null,
  ].filter((note) => note !== null);

  return (
    <View style={styles.observation}>
      <Text style={{ color: theme.ink }}>
        {label} · {observation.value}
        {units[observation.unit]} · {observation.date}
      </Text>
      <Text style={{ color: theme.muted }}>{notes.join(" · ")}</Text>
      <ContextAction
        expanded={expanded}
        label={`${expanded ? "Hide" : "Show"} brief sources for ${label.toLowerCase()}`}
        onPress={() => setExpanded(!expanded)}
      />
      {expanded &&
        observation.sources.map((source) => (
          <SourceDetail key={source.reference} source={source} />
        ))}
    </View>
  );
};

const BriefContents = ({ brief }: { brief: ReadyBrief }) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  return (
    <>
      {brief.observations.map((observation) => (
        <BriefObservation key={observation.kind} observation={observation} />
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
  view,
  generate,
  reload,
}: {
  view: BriefView;
  generate: () => void;
  reload: () => void;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  if (view.state === "ready") {
    return <BriefContents brief={view} />;
  }

  const initial = view.state === "empty";
  const pending = view.state === "pending";

  return (
    <>
      <Text accessibilityLiveRegion="polite" style={{ color: theme.muted }}>
        {messages[view.state]}
      </Text>
      {pending ? (
        <ContextAction label="Check brief status" onPress={reload} />
      ) : (
        <ContextAction
          label={
            initial ? "Generate synthetic brief" : "Try synthetic brief again"
          }
          onPress={generate}
        />
      )}
    </>
  );
};

export const SyntheticBrief = ({
  accountId,
  context,
  onAuthenticationRequired,
}: {
  accountId: string;
  context: ReadyContext;
  onAuthenticationRequired: () => void;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const { date, timeZone, revision } = context;

  const read = useCallback(
    (client: CompanionClient, signal: AbortSignal) =>
      client.brief({ date, timeZone }, signal),
    [date, timeZone]
  );

  const current = useCompanionRead(
    accountId,
    revision,
    read,
    onAuthenticationRequired
  );

  const { command, reset, send } = useGenerateBrief(
    accountId,
    onAuthenticationRequired
  );

  const loaded = current.state.kind === "ready" ? current.state.value : null;
  const view = command?.kind === "received" ? command.view : loaded;

  const reload = () => {
    reset();
    current.reload();
  };

  const generate = () => {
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
      {command?.kind === "sending" && (
        <Text style={{ color: theme.muted }}>Preparing synthetic brief…</Text>
      )}
      {command?.kind === "uncertain" && (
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
      )}
      {view !== null &&
        command?.kind !== "sending" &&
        command?.kind !== "uncertain" && (
          <BriefStatus
            view={
              view.state === "ready" && view.contextRevision !== revision
                ? { state: "outdated" }
                : view
            }
            generate={generate}
            reload={reload}
          />
        )}
      {command === undefined && current.state.kind === "failed" && (
        <ContextAction label="Reload brief" onPress={reload} />
      )}
    </GloupsCard>
  );
};
