import { GloupsCard, gloupsThemes } from "@gloups/ui";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import {
  Alert,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";

import { useAccount } from "./account-context";
import { appleHealth } from "./apple-health";
import { appleHealthFreshnessMessage } from "./apple-health-freshness";
import {
  connectHealthDevice,
  healthDevice,
  healthStreams,
  openHealthSession,
  streamNeedsRefresh,
  syncAppleHealth,
} from "./apple-health-sync";
import type { ImportContext } from "./apple-health-sync";
import { SessionRetiredError } from "./auth-client";
import { AccountStatusScreen } from "./auth-route-screen";
import { CompanionScreenFrame } from "./companion-screen-frame";

type Action = "load" | "connect" | "pause" | "remove" | "retry";

type Status = Awaited<ReturnType<ImportContext["client"]["status"]>>;

type Available = Extract<Status, { state: "available" }>;

const styles = StyleSheet.create({
  action: { alignSelf: "flex-start", justifyContent: "center", minHeight: 44 },
  card: { gap: 8, padding: 16 },
  title: { fontSize: 16, fontWeight: "600" },
});

const applyAction = async (
  context: ImportContext,
  current: Available,
  action: Exclude<Action, "load">
) => {
  switch (action) {
    case "connect":
    case "retry": {
      const status =
        action === "connect"
          ? await connectHealthDevice(context, current)
          : current;

      const sync = await syncAppleHealth(context, status, {
        action: "read",
        streams: healthStreams,
      });

      const results = sync.state === "completed" ? sync.streams : [];

      return {
        failed: results.some((result) => result.state === "failed"),
        refresh: action === "connect" || results.some(streamNeedsRefresh),
      };
    }

    case "pause":
    case "remove": {
      const generation = current.connection?.generation;

      if (generation === undefined) {
        return { failed: false, refresh: false };
      }

      await context.client.changeConnection(
        { expectedGeneration: generation, kind: action },
        context.signal
      );

      return { failed: false, refresh: true };
    }

    default: {
      const exhaustive: never = action;

      return exhaustive;
    }
  }
};

const connectionMessage = (
  view: Status | null,
  action: Action | null,
  failed: boolean
) => {
  if (action !== null && action !== "load") {
    return action === "remove"
      ? "Removing imported records…"
      : "Updating Apple Health…";
  }

  if (failed) {
    return "Couldn't complete the Apple Health update. Try again.";
  }

  if (view?.state === "unavailable" || appleHealth === null) {
    return "Apple Health is unavailable.";
  }

  if (view === null) {
    return "Checking Apple Health connection…";
  }

  if (!view.storageGranted) {
    return "Health record storage is off. New imports are disabled.";
  }

  if (view.connection?.phase === "paused") {
    return "Import paused. Previously imported records are kept.";
  }

  if (view.connection?.phase !== "active") {
    return "Apple Health isn't connected.";
  }

  return appleHealthFreshnessMessage(view, Date.now());
};

const useHealthConnection = (accountId: string) => {
  const [view, setView] = useState<Status | null>(null);
  const [pending, setPending] = useState<Action | null>(null);
  const [localDevice, setLocalDevice] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [removed, setRemoved] = useState(false);
  const focus = useRef<AbortController | null>(null);
  const active = useRef<Promise<void> | null>(null);

  const run = useCallback(
    async (action: Action) => {
      const request = focus.current;

      if (request === null || active.current !== null) {
        return;
      }

      const { signal } = request;

      const perform = async () => {
        try {
          setPending(action);
          setFailed(false);
          setRemoved(false);

          const context = await openHealthSession(accountId, signal);
          const { assertCurrent, client } = context;

          if (appleHealth !== null) {
            const device = await healthDevice();
            await assertCurrent();
            setLocalDevice(device);
          }

          const current = await client.status(signal);
          await assertCurrent();
          setView(current);

          if (current.state !== "available" || action === "load") {
            return;
          }

          const result = await applyAction(context, current, action).catch(
            () => ({
              failed: true,
              refresh: true,
            })
          );

          await assertCurrent();

          if (result.refresh) {
            const updated = await client.status(signal);
            await assertCurrent();
            setView(updated);

            if (
              !result.failed &&
              action === "remove" &&
              updated.state === "available" &&
              updated.connection?.phase === "disconnected"
            ) {
              setRemoved(true);
            }
          }

          setFailed(result.failed);
        } catch (error) {
          if (!signal.aborted && !(error instanceof SessionRetiredError)) {
            setFailed(true);
          }
        }
      };

      const task = perform();
      active.current = task;
      await task;
      active.current = null;
      setPending(null);
    },
    [accountId]
  );

  useFocusEffect(
    useCallback(() => {
      const request = new AbortController();
      focus.current = request;

      const load = async () => {
        if (active.current !== null) {
          await active.current;
        }

        if (!request.signal.aborted) {
          await run("load");
        }
      };

      void load();

      return () => {
        request.abort();
        focus.current = null;
      };
    }, [run])
  );

  return { failed, localDevice, pending, removed, run, view };
};

const ConnectionActions = ({
  available,
  failed,
  localDevice,
  pending,
  run,
}: {
  available: Available | null;
  failed: boolean;
  localDevice: string | null;
  pending: Action | null;
  run: (action: Action) => Promise<void>;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const phase = available?.connection?.phase;

  const otherDevice =
    available?.connection?.phase === "active" &&
    localDevice !== available.connection.deviceId;

  const connectLabel =
    phase === "active" ? "Connect this device" : "Connect Apple Health";

  const connectionAction = phase === "paused" ? "Resume imports" : connectLabel;

  const actionButton = (label: string, action: Action) => (
    <Pressable
      accessibilityRole="button"
      disabled={pending !== null}
      onPress={() => {
        void run(action);
      }}
      style={styles.action}
    >
      <Text style={{ color: theme.protein }}>{label}</Text>
    </Pressable>
  );

  const confirmRemove = () =>
    Alert.alert(
      "Remove imported Apple Health data?",
      "This deletes the Gloups copy and stops imports. Apple Health and your manual check-ins are kept.",
      [
        { style: "cancel", text: "Cancel" },
        {
          onPress: () => {
            void run("remove");
          },
          style: "destructive",
          text: "Remove data",
        },
      ]
    );

  return (
    <>
      {phase === "active" && (
        <View>
          {otherDevice ? (
            <Text style={{ color: theme.muted }}>
              Apple Health imports run on the connected device.
            </Text>
          ) : (
            actionButton("Retry import", "retry")
          )}
          {actionButton("Pause imports", "pause")}
          <Text style={{ color: theme.muted }}>
            Pausing keeps records already in Gloups.
          </Text>
        </View>
      )}
      {available?.storageGranted &&
        appleHealth !== null &&
        (phase !== "active" || otherDevice) &&
        actionButton(connectionAction, "connect")}
      {(phase === "active" || phase === "paused") && (
        <View>
          <Pressable
            accessibilityRole="button"
            disabled={pending !== null}
            onPress={confirmRemove}
            style={styles.action}
          >
            <Text style={{ color: theme.protein }}>Remove imported data</Text>
          </Pressable>
          <Text style={{ color: theme.muted }}>
            Removes the Gloups copy and stops imports. It keeps Apple Health and
            your manual check-ins.
          </Text>
        </View>
      )}
      {failed &&
        phase !== "active" &&
        actionButton("Refresh connection", "load")}
    </>
  );
};

const HealthConnectionScreen = ({ accountId }: { accountId: string }) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  const { failed, localDevice, pending, removed, run, view } =
    useHealthConnection(accountId);

  const available = view?.state === "available" ? view : null;
  const last = available?.lastImportedAt ?? null;

  return (
    <CompanionScreenFrame
      title="Apple Health"
      testID="apple-health-connection-heading"
    >
      <GloupsCard style={styles.card}>
        <Text
          accessibilityRole="header"
          style={[styles.title, { color: theme.ink }]}
        >
          Connection
        </Text>
        <Text accessibilityLiveRegion="polite" style={{ color: theme.muted }}>
          {connectionMessage(view, pending, failed)}
        </Text>
        {last && (
          <Text style={{ color: theme.muted }}>
            Last successful import: {new Date(last).toLocaleString()}
          </Text>
        )}
        {removed && (
          <Text accessibilityLiveRegion="polite" style={{ color: theme.ink }}>
            Imported data removed.
          </Text>
        )}
        <ConnectionActions
          available={available}
          failed={failed}
          localDevice={localDevice}
          pending={pending}
          run={run}
        />
      </GloupsCard>
    </CompanionScreenFrame>
  );
};

export const AppleHealthConnectionRoute = () => {
  const { state } = useAccount();

  return state.status === "authenticated" ? (
    <HealthConnectionScreen
      key={state.data.account.id}
      accountId={state.data.account.id}
    />
  ) : (
    <AccountStatusScreen />
  );
};
