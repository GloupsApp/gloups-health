import type { AppleHealthMovementView } from "@gloups/shared/contracts";
import { GloupsCard, gloupsThemes } from "@gloups/ui";
import { useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";

import { appleHealth } from "./apple-health";
import type { AppleHealthCardState } from "./today-apple-health-store";

type ReadyView = Extract<AppleHealthMovementView, { state: "ready" }>;

type Workout = ReadyView["workouts"][number];

const names: Record<Workout["activity"], string> = {
  cycling: "Cycling",
  hiking: "Hiking",
  other: "Other workout",
  running: "Running",
  strength: "Strength training",
  swimming: "Swimming",
  walking: "Walking",
  yoga: "Yoga",
};

const styles = StyleSheet.create({
  action: { alignSelf: "flex-start", justifyContent: "center", minHeight: 44 },
  card: { gap: 8, padding: 16 },
  detail: { gap: 4, paddingBottom: 8 },
  row: { gap: 4, justifyContent: "center", minHeight: 44 },
  title: { fontSize: 16, fontWeight: "600" },
});

const WorkoutRow = ({
  workout,
  timeZone,
}: {
  workout: Workout;
  timeZone: string;
}) => {
  const [open, setOpen] = useState(false);
  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const start = new Date(workout.startsAt);
  const end = new Date(workout.endsAt);

  const formatter = new Intl.DateTimeFormat("en", {
    timeStyle: "short",
    timeZone,
  });

  const duration = Math.round((end.getTime() - start.getTime()) / 60_000);

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={styles.row}
      >
        <Text style={{ color: theme.ink }}>{names[workout.activity]}</Text>
        <Text style={{ color: theme.muted }}>
          {formatter.format(start)} · {duration} min
        </Text>
      </Pressable>
      {open && (
        <View style={styles.detail}>
          <Text style={{ color: theme.muted }}>
            Apple Health · {workout.source.name}
          </Text>
          <Text style={{ color: theme.ink }}>Duration: {duration} min</Text>
          <Text style={{ color: theme.ink }}>
            Distance:{" "}
            {workout.distanceMeters === null
              ? "No data"
              : `${workout.distanceMeters.toLocaleString()} m`}
          </Text>
          <Text style={{ color: theme.ink }}>
            Energy:{" "}
            {workout.energyKcal === null
              ? "No data"
              : `${workout.energyKcal.toLocaleString()} kcal`}
          </Text>
        </View>
      )}
    </View>
  );
};

const statusText = (
  view: AppleHealthMovementView | null,
  importing: boolean,
  failed: boolean
) => {
  if (appleHealth === null || view?.state === "unavailable") {
    return "Apple Health workouts are unavailable.";
  }

  if (view?.state === "storage_required") {
    return "Allow health record storage in Settings to import workouts.";
  }

  if (importing) {
    return "Importing workouts…";
  }

  if (failed) {
    return "Couldn't refresh workouts. Try again.";
  }

  if (view === null) {
    return "Checking Apple Health availability…";
  }

  if (view.workouts.length === 0) {
    return "No readable workouts for this day.";
  }

  return null;
};

export const AppleHealthWorkoutCard = ({
  state: { busy, connectionNotice, failed, importing, onAction, view },
  timeZone,
}: {
  state: AppleHealthCardState<AppleHealthMovementView>;
  timeZone: string;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const ready = view?.state === "ready" ? view : null;
  const status = connectionNotice ?? statusText(view, importing, failed);
  const canImport = ready !== null && ready.importWindow !== null;
  const canRetryRead = failed && view === null;

  return (
    <GloupsCard style={styles.card}>
      <Text
        accessibilityRole="header"
        style={[styles.title, { color: theme.ink }]}
      >
        Workouts
      </Text>
      {ready && ready.workouts.length > 0 && (
        <Text style={{ color: theme.muted }}>
          Workouts are shown on the day they started.
        </Text>
      )}
      {ready?.workouts.map((workout) => (
        <WorkoutRow key={workout.id} timeZone={timeZone} workout={workout} />
      ))}
      {ready?.workoutsImportedAt && (
        <Text style={{ color: theme.muted }}>
          Last successful import:{" "}
          {new Date(ready.workoutsImportedAt).toLocaleString()}
        </Text>
      )}
      {status && (
        <Text accessibilityLiveRegion="polite" style={{ color: theme.muted }}>
          {status}
        </Text>
      )}
      {!importing &&
        connectionNotice === null &&
        (canImport || canRetryRead) && (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => {
              onAction(canImport ? "import" : "read");
            }}
            style={styles.action}
          >
            <Text style={{ color: theme.protein }}>
              {canImport ? "Import workouts" : "Try again"}
            </Text>
          </Pressable>
        )}
    </GloupsCard>
  );
};
