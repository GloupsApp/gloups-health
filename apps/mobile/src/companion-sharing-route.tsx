import type { SharingChange, SharingView } from "@gloups/contracts";
import { AccountApiError } from "@gloups/contracts/client";
import { GloupsCard, gloupsThemes } from "@gloups/ui";
import { randomUUID } from "expo-crypto";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, useColorScheme } from "react-native";

import { useAccount } from "./account-context";
import { SessionRetiredError } from "./auth-client";
import { AccountStatusScreen } from "./auth-route-screen";
import { openCompanionSession } from "./companion-client";
import type { CompanionClient } from "./companion-client";
import {
  CompanionHeaderAction,
  CompanionScreenFrame,
} from "./companion-screen-frame";
import { useCompanionRead } from "./use-companion-read";

const styles = StyleSheet.create({
  action: { alignSelf: "flex-start", justifyContent: "center", minHeight: 44 },
  card: { gap: 12, padding: 16 },
  heading: { fontSize: 17, fontWeight: "600" },
});

type Available = Exclude<SharingView, { state: "unavailable" }>;

const labels = {
  check_in_ratings: "Check-in energy and mood ratings",
  meal_records: "Meal times and recorded energy",
  movement: "Steps, exercise time, and active energy",
  sleep: "Sleep intervals",
  workouts: "Workouts",
} satisfies Record<Available["policy"]["categories"][number], string>;

const readSharing = (client: CompanionClient, signal: AbortSignal) =>
  client.sharing(signal);

const SharingAction = ({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={styles.action}
    >
      <Text style={{ color: theme.protein }}>{label}</Text>
    </Pressable>
  );
};

const SharingDetails = ({
  decision,
  busy,
  choose,
}: {
  decision: Available;
  busy: boolean;
  choose: (granted: boolean) => void;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const granted = decision.state === "granted";

  return (
    <>
      <Text
        accessibilityRole="header"
        style={[styles.heading, { color: theme.ink }]}
      >
        Gloups synthetic processor
      </Text>
      <Text style={{ color: theme.ink }}>
        This processor runs inside the test API to prepare a daily companion
        brief or answer a question. Dated context stays in memory during
        processing.
      </Text>
      <Text style={{ color: theme.ink }}>
        The context covers the selected date and two preceding dates. It
        includes source labels and observation times.
      </Text>
      <Text style={{ color: theme.ink }}>
        The companion can use{" "}
        {decision.policy.categories
          .map((category) => labels[category])
          .join(", ")}
        . Notes, meal names, and meal details stay in your diary.
      </Text>
      <Text style={{ color: theme.muted }}>
        Sharing is optional. Apple Health access and health record storage have
        separate settings.
      </Text>
      <Text accessibilityLiveRegion="polite" style={{ color: theme.ink }}>
        {granted ? "Sharing is on." : "Sharing is off."}
      </Text>
      {decision.state === "renewal_required" && (
        <Text style={{ color: theme.muted }}>
          The processing scope changed. Review the categories before allowing
          sharing again.
        </Text>
      )}
      {!busy && (
        <SharingAction
          label={granted ? "Withdraw permission" : "Allow synthetic processing"}
          onPress={() => choose(!granted)}
        />
      )}
      {!busy && decision.state === "undecided" && (
        <SharingAction label="Keep sharing off" onPress={() => choose(false)} />
      )}
    </>
  );
};

const SharingPermission = ({
  accountId,
  onPreview,
  refresh,
}: {
  accountId: string;
  onPreview: () => void;
  refresh: () => void;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  const { state, reload } = useCompanionRead(
    accountId,
    "sharing",
    readSharing,
    refresh
  );

  const active = useRef<AbortController | null>(null);
  const inFlight = useRef(false);
  const [pending, setPending] = useState<SharingChange>();
  const [notice, setNotice] = useState<string>();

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

  const save = async (change: SharingChange) => {
    const signal = active.current?.signal;

    if (signal === undefined || signal.aborted || inFlight.current) {
      return;
    }

    inFlight.current = true;
    setPending(change);
    setNotice(undefined);

    try {
      const { assertCurrent, client } = await openCompanionSession(
        accountId,
        signal
      );

      await client.changeSharing(change, signal);
      await assertCurrent();
      signal.throwIfAborted();
      inFlight.current = false;
      setPending(undefined);
      reload();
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
      } else if (error instanceof AccountApiError && error.status === 409) {
        setPending(undefined);
        setNotice("Sharing changed. Review the current permission.");
        reload();
      } else {
        setNotice("The change could not be confirmed.");
      }
    }
  };

  const decision = state.kind === "ready" ? state.value : null;

  const choose = (granted: boolean) => {
    if (decision === null || decision.state === "unavailable") {
      return;
    }

    void save({
      expectedGeneration: decision.generation,
      granted,
      policyKey: decision.policy.key,
      requestId: randomUUID(),
    });
  };

  return (
    <GloupsCard style={styles.card}>
      {state.kind === "loading" && (
        <Text style={{ color: theme.muted }}>Loading sharing settings…</Text>
      )}
      {state.kind === "failed" && (
        <SharingAction label="Reload sharing settings" onPress={reload} />
      )}
      {decision?.state === "unavailable" && (
        <Text style={{ color: theme.muted }}>
          Companion processing is unavailable on this server.
        </Text>
      )}
      {decision !== null && decision.state !== "unavailable" && (
        <SharingDetails
          busy={pending !== undefined}
          choose={choose}
          decision={decision}
        />
      )}
      {decision?.state === "granted" && pending === undefined && (
        <SharingAction label="Preview companion context" onPress={onPreview} />
      )}
      {notice !== undefined && (
        <Text accessibilityLiveRegion="polite" style={{ color: theme.muted }}>
          {notice}
        </Text>
      )}
      {pending !== undefined && notice === undefined && (
        <Text style={{ color: theme.muted }}>Saving your choice…</Text>
      )}
      {pending !== undefined && notice !== undefined && (
        <SharingAction
          label="Retry sharing choice"
          onPress={() => {
            void save(pending);
          }}
        />
      )}
    </GloupsCard>
  );
};

export const CompanionSharingRoute = () => {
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
          label="Back to Settings"
          onPress={() => router.back()}
        />
      }
      testID="sharing-heading"
      title="Companion data sharing"
    >
      <SharingPermission
        accountId={accountId}
        key={accountId}
        onPreview={() => router.push("/companion-context")}
        refresh={refresh}
      />
    </CompanionScreenFrame>
  );
};
