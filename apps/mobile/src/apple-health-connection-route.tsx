import type { AppleHealthConnectionView } from "@gloups/contracts";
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
import {
  connectHealthDevice,
  healthDevice,
  healthStreams,
  openHealthSession,
  syncAppleHealth,
} from "./apple-health-sync";
import type { ImportContext } from "./apple-health-sync";
import { AccountStatusScreen } from "./auth-route-screen";
import { CompanionScreenFrame } from "./companion-screen-frame";

type Action = "load" | "connect" | "pause" | "remove" | "retry";

type Available = Extract<AppleHealthConnectionView, { state: "available" }>;

const styles = StyleSheet.create({
  action: { alignSelf: "flex-start", justifyContent: "center", minHeight: 44 },
  card: { gap: 8, padding: 16 },
  title: { fontSize: 16, fontWeight: "600" },
});

const applyAction = async (
  context: ImportContext,
  current: Available,
  action: Action
) => {
  switch (action) {
    case "load": {
      return current;
    }

    case "connect": {
      const connected = await connectHealthDevice(context, current);
      await syncAppleHealth(context, healthStreams, "read");

      return connected;
    }

    case "retry": {
      await syncAppleHealth(context, healthStreams, "read");

      return current;
    }

    case "pause":
    case "remove": {
      const generation = current.connection?.generation;

      return generation === undefined
        ? current
        : context.client.changeConnection(
            {
              expectedGeneration: generation,
              kind: action,
            },
            context.signal
          );
    }

    default: {
      const exhaustive: never = action;

      return exhaustive;
    }
  }
};

const freshness = (view: Available) => {
  if (
    view.connection?.phase !== "active" &&
    view.connection?.phase !== "paused"
  ) {
    return null;
  }

  let latest = 0;

  for (const cursor of view.connection.cursors) {
    latest = Math.max(latest, Date.parse(cursor.importedAt));
  }

  return latest === 0 ? null : new Date(latest);
};

const connectionMessage = (
  view: AppleHealthConnectionView | null,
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

  const last = freshness(view);

  if (
    last === null ||
    !view.connection.cursors.some(({ readable }) => readable)
  ) {
    return "Connected. No readable records have been imported yet.";
  }

  return Date.now() - last.getTime() > 24 * 60 * 60 * 1000
    ? "Last import was over a day ago."
    : "Apple Health is up to date.";
};

const useHealthConnection = (accountId: string) => {
  const [view, setView] = useState<AppleHealthConnectionView | null>(null);
  const [pending, setPending] = useState<Action | null>(null);
  const [localDevice, setLocalDevice] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [removed, setRemoved] = useState(false);
  const active = useRef<AbortController | null>(null);

  const run = useCallback(
    async (action: Action) => {
      if (active.current !== null) {
        return;
      }

      const request = new AbortController();
      active.current = request;
      setPending(action);
      setFailed(false);
      setRemoved(false);

      try {
        const context = await openHealthSession(accountId, request.signal);

        if (appleHealth !== null) {
          const device = await healthDevice();
          await context.assertCurrent();
          setLocalDevice(device);
        }

        const current = await context.client.connection(context.signal);
        await context.assertCurrent();
        setView(current);

        if (current.state === "available" && action !== "load") {
          const updated = await applyAction(context, current, action);
          await context.assertCurrent();
          setView(updated);

          if (
            action === "remove" &&
            updated.state === "available" &&
            updated.connection?.phase === "disconnected"
          ) {
            setRemoved(true);
          }

          if (action === "retry" || action === "connect") {
            const refreshed = await context.client.connection(context.signal);
            await context.assertCurrent();
            setView(refreshed);
          }
        }
      } catch {
        if (!request.signal.aborted) {
          setFailed(true);
        }
      }

      if (active.current === request) {
        active.current = null;
        setPending(null);
      }
    },
    [accountId]
  );

  useFocusEffect(
    useCallback(() => {
      void run("load");

      return () => {
        active.current?.abort();
        active.current = null;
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
  const last = available === null ? null : freshness(available);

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
            Last successful import: {last.toLocaleString()}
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
