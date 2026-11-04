import type { InferenceContext } from "@gloups/contracts";
import { GloupsCard, gloupsThemes } from "@gloups/ui";
import { useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, Text, useColorScheme, View } from "react-native";

import { useAccount } from "./account-context";
import { AccountStatusScreen } from "./auth-route-screen";
import type { CompanionClient } from "./companion-client";
import {
  CompanionHeaderAction,
  CompanionScreenFrame,
} from "./companion-screen-frame";
import { dayLabel, localDay, moveDay } from "./day-selection";
import {
  ContextAction,
  factLabels,
  SourceDetail,
  units,
} from "./inference-context-details";
import { SyntheticBrief } from "./synthetic-brief";
import { useCompanionRead } from "./use-companion-read";

type Ready = Extract<InferenceContext, { state: "ready" }>;

type PreviewDay = Ready["days"][number];

type Fact = PreviewDay["facts"][number];

const styles = StyleSheet.create({
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  card: { gap: 14, padding: 16 },
  fact: { gap: 4 },
  heading: { fontSize: 16, fontWeight: "600" },
});

const status = {
  permission_required:
    "Allow companion data sharing in Settings to preview the dated context.",
  storage_required:
    "Allow health record storage in Settings to see the context.",
  unavailable: "Companion processing is unavailable on this server.",
} satisfies Record<Exclude<InferenceContext["state"], "ready">, string>;

const PreviewFact = ({ fact }: { fact: Fact }) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const [expanded, setExpanded] = useState(false);
  const label = factLabels[fact.kind];
  const sourceLabel = fact.kind === "meals" ? "meal" : label.toLowerCase();

  const details = [
    fact.basis === "observation" ? "Self-reported" : "From recorded data",
    fact.coverage === "partial" ? "Partial records" : null,
    fact.freshness === "stale" ? "Older import" : null,
    fact.freshness === "unknown" && fact.coverage !== "missing"
      ? "Import time unknown"
      : null,
    fact.conflicting ? "Sources overlap" : null,
    fact.truncated ? "More source records than the preview includes" : null,
  ].filter((detail) => detail !== null);

  return (
    <View style={styles.fact}>
      <Text style={{ color: theme.ink }}>
        {label} ·{" "}
        {fact.value === null ? "No record" : `${fact.value}${units[fact.unit]}`}
      </Text>
      <Text style={{ color: theme.muted }}>{details.join(" · ")}</Text>
      {fact.sources.length > 0 && (
        <ContextAction
          expanded={expanded}
          label={`${expanded ? "Hide" : "Show"} ${sourceLabel} sources`}
          onPress={() => setExpanded(!expanded)}
        />
      )}
      {expanded &&
        fact.sources.map((source) => (
          <SourceDetail key={source.reference} source={source} />
        ))}
    </View>
  );
};

const PreviewDate = ({
  day,
  timeZone,
}: {
  day: PreviewDay;
  timeZone: string;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  return (
    <GloupsCard style={styles.card}>
      <Text
        accessibilityRole="header"
        style={[styles.heading, { color: theme.ink }]}
      >
        {dayLabel({ date: day.date, timeZone })}
      </Text>
      {day.health === "unavailable" && (
        <Text style={{ color: theme.muted }}>
          Apple Health imports are unavailable.
        </Text>
      )}
      {day.facts.map((fact) => (
        <PreviewFact fact={fact} key={fact.kind} />
      ))}
    </GloupsCard>
  );
};

const ContextPreview = ({
  accountId,
  refresh,
}: {
  accountId: string;
  refresh: () => void;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  const [navigation, setNavigation] = useState(() => {
    const initial = localDay();

    return { selection: initial, today: initial };
  });

  const { selection, today } = navigation;

  const step = (offset: -1 | 1) =>
    setNavigation((current) => ({
      ...current,
      selection: moveDay(current.selection, offset),
    }));

  const { date, timeZone } = selection;

  const read = useCallback(
    (client: CompanionClient, signal: AbortSignal) =>
      client.previewContext({ date, timeZone }, signal),
    [date, timeZone]
  );

  const { reload, state } = useCompanionRead(
    accountId,
    `${date}:${timeZone}`,
    read,
    refresh
  );

  const context = state.kind === "ready" ? state.value : null;

  return (
    <>
      <GloupsCard style={styles.card}>
        <Text style={[styles.heading, { color: theme.ink }]}>
          {dayLabel(selection)}
        </Text>
        <Text style={{ color: theme.muted }} testID="context-selected-date">
          {date} · {timeZone}
        </Text>
        <Text style={{ color: theme.muted }}>
          The synthetic processor can use this date and the two preceding dates.
          Each fact includes up to four source records.
        </Text>
        <View style={styles.actions}>
          <ContextAction
            label="Previous context date"
            onPress={() => step(-1)}
          />
          {date < today.date && (
            <ContextAction label="Next context date" onPress={() => step(1)} />
          )}
        </View>
        <ContextAction label="Refresh context" onPress={reload} />
        {state.kind === "loading" && (
          <Text style={{ color: theme.muted }}>Loading context…</Text>
        )}
        {state.kind === "failed" && (
          <Text style={{ color: theme.muted }}>Could not load context.</Text>
        )}
        {context !== null && context.state !== "ready" && (
          <Text style={{ color: theme.muted }}>{status[context.state]}</Text>
        )}
      </GloupsCard>
      {context !== null && (
        <SyntheticBrief
          accountId={accountId}
          context={context}
          key={
            context.state === "ready"
              ? context.revision
              : `${date}:${timeZone}:${context.state}`
          }
          onAuthenticationRequired={refresh}
          onReloadContext={reload}
        />
      )}
      {context?.state === "ready" &&
        context.days.map((day) => (
          <PreviewDate
            day={day}
            key={`${day.date}:${day.revision}`}
            timeZone={timeZone}
          />
        ))}
    </>
  );
};

export const CompanionContextRoute = () => {
  const router = useRouter();
  const { state, refresh } = useAccount();

  if (state.status !== "authenticated") {
    return <AccountStatusScreen />;
  }

  const accountId = state.data.account.id;

  return (
    <CompanionScreenFrame
      leading={
        <CompanionHeaderAction
          icon="back"
          label="Back to data sharing"
          onPress={() => router.back()}
        />
      }
      testID="companion-context-heading"
      title="Companion context"
    >
      <ContextPreview accountId={accountId} key={accountId} refresh={refresh} />
    </CompanionScreenFrame>
  );
};
