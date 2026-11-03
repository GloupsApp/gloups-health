import type { AppleHealthSleepView } from "@gloups/contracts";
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
import { useAppleHealthImport } from "./use-apple-health-import";
import type { AppleHealthImportOperations } from "./use-apple-health-import";

const styles = StyleSheet.create({
  action: { alignSelf: "flex-start", justifyContent: "center", minHeight: 44 },
  card: { gap: 8, padding: 16 },
  measurement: { flex: 1, gap: 4 },
  measurements: { flexDirection: "row", gap: 12 },
  title: { fontSize: 16, fontWeight: "600" },
  value: { fontSize: 18, fontWeight: "600" },
});

const durationLabel = (seconds: number | null) => {
  if (seconds === null) {
    return "No data";
  }

  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);

  return hours > 0 ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
};

const sleepStatus = ({
  failed,
  importing,
  noReadableRecords,
  view,
}: {
  failed: boolean;
  importing: boolean;
  noReadableRecords: boolean;
  view: AppleHealthSleepView | null;
}) => {
  if (appleHealth === null) {
    return "Apple Health is unavailable on this device.";
  }

  if (view?.state === "unavailable") {
    return "Apple Health imports are unavailable in this environment.";
  }

  if (view?.state === "storage_required") {
    return "Allow health record storage in Settings to connect Apple Health.";
  }

  if (importing) {
    return "Importing sleep…";
  }

  if (failed) {
    return "Couldn't refresh Apple Health. Try again.";
  }

  if (view === null) {
    return "Checking Apple Health availability…";
  }

  if (noReadableRecords || view.night === null) {
    return "No readable sleep records. This can mean there is no data or Gloups does not have access.";
  }

  return null;
};

export const AppleHealthSleepCard = ({
  accountId,
  onAuthenticationRequired,
  timeZone,
}: {
  accountId: string;
  onAuthenticationRequired: () => void;
  timeZone: string;
}) => {
  const operations = useMemo<AppleHealthImportOperations<AppleHealthSleepView>>(
    () => ({
      importRecords: async (current, { assertCurrent, client, signal }) => {
        if (appleHealth === null || current.state !== "ready") {
          return null;
        }

        await appleHealth.requestSleepAccess();
        await assertCurrent();
        const samples = await appleHealth.readSleep();
        await assertCurrent();

        const view = await client.importSleep(
          {
            expectedSettingsRevision: current.settingsRevision,
            samples,
            timeZone,
          },
          signal
        );

        return { empty: samples.length === 0, view };
      },
      read: ({ client, signal }) => client.sleep(timeZone, signal),
    }),
    [timeZone]
  );

  const { failed, importing, noReadableRecords, run, view } =
    useAppleHealthImport(accountId, onAuthenticationRequired, operations);

  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const ready = view?.state === "ready" ? view : null;
  const night = ready?.night;

  const status = sleepStatus({ failed, importing, noReadableRecords, view });

  const canRetry =
    appleHealth !== null && (ready !== null || (failed && view === null));

  const action = ready?.lastImportedAt
    ? "Refresh sleep"
    : "Connect Apple Health";

  return (
    <GloupsCard style={styles.card}>
      <Text
        accessibilityRole="header"
        style={[styles.title, { color: theme.ink }]}
      >
        Sleep
      </Text>
      {night && (
        <>
          <Text style={{ color: theme.muted }}>
            Night ending {night.date} · {night.timeZone}
          </Text>
          <View style={styles.measurements}>
            <View style={styles.measurement}>
              <Text style={{ color: theme.muted }}>Time in bed</Text>
              <Text style={[styles.value, { color: theme.ink }]}>
                {durationLabel(night.inBedSeconds)}
              </Text>
            </View>
            <View style={styles.measurement}>
              <Text style={{ color: theme.muted }}>Time asleep</Text>
              <Text style={[styles.value, { color: theme.ink }]}>
                {durationLabel(night.asleepSeconds)}
              </Text>
            </View>
          </View>
          <Text style={{ color: theme.muted }}>
            Apple Health · {night.source.name}
          </Text>
        </>
      )}
      {ready?.lastImportedAt && (
        <Text style={{ color: theme.muted }}>
          Records imported {new Date(ready.lastImportedAt).toLocaleString()}
        </Text>
      )}
      {status && (
        <Text accessibilityLiveRegion="polite" style={{ color: theme.muted }}>
          {status}
        </Text>
      )}
      {canRetry && !importing && (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            void run(ready === null ? "read" : "import");
          }}
          style={styles.action}
        >
          <Text style={{ color: theme.protein }}>
            {ready === null ? "Try again" : action}
          </Text>
        </Pressable>
      )}
    </GloupsCard>
  );
};
