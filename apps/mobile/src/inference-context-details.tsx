import type { InferenceContext } from "@gloups/contracts";
import { gloupsThemes } from "@gloups/ui";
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
