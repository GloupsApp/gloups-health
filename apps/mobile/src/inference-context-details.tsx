import type { BriefView, InferenceContext } from "@gloups/contracts";
import { gloupsThemes } from "@gloups/ui";
import { useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";

type Fact = Extract<
  InferenceContext,
  { state: "ready" }
>["days"][number]["facts"][number];

const styles = StyleSheet.create({
  action: { alignSelf: "flex-start", justifyContent: "center", minHeight: 44 },
  observation: { gap: 4 },
  source: { gap: 4, paddingLeft: 10 },
});

export const factLabels = {
  active_energy: "Active energy",
  asleep: "Time asleep",
  energy: "Check-in energy",
  exercise: "Exercise",
  in_bed: "Time in bed",
  meal_energy: "Recorded meal energy",
  meals: "Meals",
  mood: "Mood",
  steps: "Steps",
  workouts: "Workouts",
} satisfies Record<Fact["kind"], string>;

export const units = {
  count: "",
  kcal: " kcal",
  minutes: " min",
  rating_out_of_five: "/5",
  seconds: " s",
  steps: " steps",
} satisfies Record<Fact["unit"], string>;

export const SourceDetail = ({
  source,
}: {
  source: Fact["sources"][number];
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const timeZone = source.timeZone ?? "UTC";

  const time = (instant: string | null) =>
    instant === null
      ? "unknown"
      : new Date(instant).toLocaleString(undefined, { timeZone });

  return (
    <View style={styles.source}>
      <Text style={{ color: theme.ink }}>
        {source.source} · {source.reference}
      </Text>
      <Text style={{ color: theme.muted }}>
        Observed {time(source.observedFrom)}
        {source.observedTo === null ? "" : ` to ${time(source.observedTo)}`}
        {" · "}
        {source.timeZone ?? "UTC (source timezone unknown)"}
      </Text>
      <Text style={{ color: theme.muted }}>
        Recorded {time(source.recordedAt)}
        {source.importedAt === null
          ? ""
          : ` · Imported ${time(source.importedAt)}`}
      </Text>
      {source.measurement !== null && (
        <Text style={{ color: theme.muted }}>
          Source measurement · {source.measurement.value}
          {units[source.measurement.unit]}
        </Text>
      )}
    </View>
  );
};

export const ContextAction = ({
  label,
  onPress,
  expanded,
}: {
  label: string;
  onPress: () => void;
  expanded?: boolean;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={expanded === undefined ? {} : { expanded }}
      onPress={onPress}
      style={styles.action}
    >
      <Text style={{ color: theme.protein }}>{label}</Text>
    </Pressable>
  );
};

export const InferenceObservation = ({
  observation,
  usage,
}: {
  observation: Extract<BriefView, { state: "ready" }>["observations"][number];
  usage: "brief" | "answer";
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
        label={`${expanded ? "Hide" : "Show"} ${usage} sources for ${label.toLowerCase()}`}
        onPress={() => setExpanded(!expanded)}
      />
      {expanded &&
        observation.sources.map((source) => (
          <SourceDetail key={source.reference} source={source} />
        ))}
    </View>
  );
};
