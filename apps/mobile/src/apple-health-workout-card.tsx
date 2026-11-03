import type { AppleHealthMovementView } from "@gloups/contracts";
import { GloupsCard, gloupsThemes } from "@gloups/ui";
import { useMemo, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";

import { appleHealth } from "./apple-health";
import type { DaySelection } from "./day-selection";
import { useAppleHealthImport } from "./use-apple-health-import";
import type { AppleHealthImportOperations } from "./use-apple-health-import";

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
  failed: boolean,
  empty: boolean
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

  if (empty || view.workouts.length === 0) {
    return "No readable workouts for this day.";
  }

  return null;
};

export const AppleHealthWorkoutCard = ({
  accountId,
  onAuthenticationRequired,
  selection,
}: {
  accountId: string;
  onAuthenticationRequired: () => void;
  selection: DaySelection;
}) => {
  const operations = useMemo<
    AppleHealthImportOperations<AppleHealthMovementView>
  >(
    () => ({
      importRecords: async (current, { assertCurrent, client, signal }) => {
        if (
          appleHealth === null ||
          current.state !== "ready" ||
          current.importWindow === null
        ) {
          return null;
        }

        await appleHealth.requestWorkoutAccess();
        await assertCurrent();
        const samples = await appleHealth.readWorkouts(current.importWindow);
        await assertCurrent();

        const view = await client.importWorkouts(
          {
            ...selection,
            expectedSettingsRevision: current.settingsRevision,
            samples,
          },
          signal
        );

        return { empty: samples.length === 0, view };
      },
      read: ({ client, signal }) => client.movement(selection, signal),
    }),
    [selection]
  );

  const { failed, importing, noReadableRecords, run, view } =
    useAppleHealthImport(accountId, onAuthenticationRequired, operations);

  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const ready = view?.state === "ready" ? view : null;
  const status = statusText(view, importing, failed, noReadableRecords);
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
        <WorkoutRow
          key={workout.id}
          timeZone={selection.timeZone}
          workout={workout}
        />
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
      {!importing && (canImport || canRetryRead) && (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            void run(canImport ? "import" : "read");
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
