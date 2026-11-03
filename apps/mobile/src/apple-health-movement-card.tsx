import type { AppleHealthMovementView } from "@gloups/contracts";
import { GloupsCard, gloupsThemes } from "@gloups/ui";
import { useMemo } from "react";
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

const styles = StyleSheet.create({
  action: { alignSelf: "flex-start", justifyContent: "center", minHeight: 44 },
  card: { gap: 8, padding: 16 },
  metric: { gap: 3 },
  title: { fontSize: 16, fontWeight: "600" },
  value: { fontSize: 18, fontWeight: "600" },
});

const metrics = [
  { key: "steps", label: "Steps", unit: "" },
  { key: "activeEnergy", label: "Active energy", unit: " kcal" },
  { key: "exercise", label: "Exercise", unit: " min" },
] as const;

const measurementLabel = (value: number, unit: string) =>
  value > 0 && value < 1
    ? `<1${unit}`
    : `${Math.round(value).toLocaleString()}${unit}`;

const MovementTotals = ({ view }: { view: ReadyView }) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  return metrics.map(({ key, label, unit }) => {
    const metric = view[key];

    return (
      <View key={key} style={styles.metric}>
        <Text style={{ color: theme.muted }}>{label}</Text>
        <Text style={[styles.value, { color: theme.ink }]}>
          {metric ? measurementLabel(metric.value, unit) : "No data"}
        </Text>
        {metric && (
          <Text style={{ color: theme.muted }}>
            {metric.sources.map(({ name }) => name).join(", ")}
          </Text>
        )}
      </View>
    );
  });
};

const statusText = (
  view: AppleHealthMovementView | null,
  importing: boolean,
  failed: boolean,
  noReadableRecords: boolean
) => {
  if (appleHealth === null) {
    return "Apple Health is unavailable on this device.";
  }

  if (view?.state === "unavailable") {
    return "Apple Health imports are unavailable in this environment.";
  }

  if (view?.state === "storage_required") {
    return "Allow health record storage in Settings to import movement.";
  }

  if (importing) {
    return "Importing movement…";
  }

  if (failed) {
    return "Couldn't refresh movement. Try again.";
  }

  if (view === null) {
    return "Checking Apple Health availability…";
  }

  if (noReadableRecords) {
    return "No readable movement records. This can mean there is no data or Gloups does not have access.";
  }

  return view.importWindow === null
    ? "Only recent days can be imported."
    : null;
};

export const AppleHealthMovementCard = ({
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

        await appleHealth.requestMovementAccess();
        await assertCurrent();
        const samples = await appleHealth.readMovement(current.importWindow);
        await assertCurrent();

        const view = await client.importMovement(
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
        Movement
      </Text>
      {ready && <MovementTotals view={ready} />}
      {ready?.incomplete && (
        <Text style={{ color: theme.muted }}>Day still in progress</Text>
      )}
      {ready?.lastImportedAt && (
        <Text style={{ color: theme.muted }}>
          Last successful import:{" "}
          {new Date(ready.lastImportedAt).toLocaleString()}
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
            {canImport ? "Import movement" : "Try again"}
          </Text>
        </Pressable>
      )}
    </GloupsCard>
  );
};
