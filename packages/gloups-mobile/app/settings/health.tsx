import { Redirect, router } from "expo-router";
import { useEffect, useEffectEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { apiFetch } from "@/api/client";
import { Eyebrow } from "@/components/eyebrow";
import { Icon } from "@/components/icon";
import { SheetHeader } from "@/components/sheet-header";
import { Tap } from "@/components/tap";
import { getHealthBridge } from "@/health/bridge";
import { healthStoreOffered } from "@/health/offered";
import {
  DEFAULT_PREFERENCES,
  readPreferences,
  writePreferences,
} from "@/health/preferences";
import type { HealthPreferences } from "@/health/preferences";
import { connectHealth, healthConnected, pullFromHealth } from "@/health/sync";
import type { SyncOutcome } from "@/health/sync";
import { t as translate } from "@/i18n";
import { useDayStore, todayKey } from "@/store/day";
import { useTheme } from "@/theme/use-theme";

/** "Apple Health" or "Apple Santé", in the app's current language. */
const storeName = () => translate("account.healthStore.iosFull");

const READ_ROWS = [
  { key: "activity", path: "M13 3 5 14h6l-1 7 8-11h-6z" },
  { key: "weight", path: "M5 19h14M6.5 19V9.5h11V19M9.5 13h5" },
  { key: "steps", path: "M8 20c-1.5-2 0-4 0-6a3 3 0 1 1 6 0c0 2 1.5 4 0 6z" },
] as const satisfies readonly { key: keyof HealthPreferences; path: string }[];

const describe = (outcome: SyncOutcome | null): string => {
  if (outcome === null) {
    return translate("account.health.status.notConnected");
  }

  switch (outcome.status) {
    case "synced": {
      if (outcome.daysWritten === 0) {
        return translate("account.health.status.upToDate");
      }

      return outcome.daysWritten === 1
        ? translate("account.health.status.daysOne", {
            count: outcome.daysWritten,
          })
        : translate("account.health.status.daysOther", {
            count: outcome.daysWritten,
          });
    }

    case "denied": {
      return translate("account.health.status.denied", { store: storeName() });
    }

    case "unavailable": {
      return translate("account.health.status.unavailable", {
        store: storeName(),
      });
    }

    default: {
      return translate("account.health.status.failed");
    }
  }
};

const HealthSettingsScreen = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [outcome, setOutcome] = useState<SyncOutcome | null>(null);
  // The screen reads Health as soon as it opens.
  const [busy, setBusy] = useState(true);

  const [preferences, setPreferences] =
    useState<HealthPreferences>(DEFAULT_PREFERENCES);

  const [available, setAvailable] = useState(false);

  const toggle = async (key: keyof HealthPreferences) => {
    const next = { ...preferences, [key]: !preferences[key] };
    setPreferences(next);
    await writePreferences(next);
  };

  const pullWith = async (stored: HealthPreferences, ask: boolean) => {
    const bridge = getHealthBridge();
    setPreferences(stored);
    const present = bridge !== null && (await bridge.isAvailable());
    setAvailable(present);

    if (!present) {
      setOutcome({
        daysWritten: 0,
        status: "unavailable",
        weightsWritten: 0,
      });

      return;
    }

    if (ask ? !(await connectHealth(bridge)) : !(await healthConnected())) {
      setOutcome(
        ask ? { daysWritten: 0, status: "denied", weightsWritten: 0 } : null
      );

      return;
    }

    const result = await pullFromHealth(
      bridge,
      {
        sync: (payload) =>
          apiFetch("/health/sync", {
            body: JSON.stringify(payload),
            headers: { "content-type": "application/json" },
            method: "POST",
          }),
      },
      new Date(),
      stored
    );

    setOutcome(result);

    if (result.status === "synced") {
      await useDayStore.getState().load(todayKey());
    }
  };

  /** Reads Health; `ask` raises the permission sheet first, which only a tap may do. */
  const runSync = (ask: boolean) =>
    readPreferences()
      .then((stored) => pullWith(stored, ask))
      .catch(() =>
        setOutcome({ daysWritten: 0, status: "failed", weightsWritten: 0 })
      )
      .finally(() => setBusy(false));

  // Only on entry: the button below is how you ask for another pass.
  const syncOnEntry = useEffectEvent(() => {
    void runSync(false);
  });

  useEffect(() => {
    syncOnEntry();
  }, []);

  const connected = outcome?.status === "synced";
  // Connected once, a failed read is retried as a sync, without the sheet.
  const linked = connected || outcome?.status === "failed";
  // The switches are about what leaves the phone, so they stay usable as soon
  // as a health store exists, even before the first sync succeeds.
  const switchable = available;

  const group = {
    backgroundColor: theme.color.card,
    borderRadius: theme.radius.card,
    overflow: "hidden",
  } as const;

  return (
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <SheetHeader done onClose={() => router.back()} />

      <ScrollView
        contentContainerStyle={{
          gap: theme.space.xl,
          paddingBottom: insets.bottom + 24,
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.xs,
        }}
      >
        <View
          style={{ gap: theme.space.xs, paddingHorizontal: theme.space.xs }}
        >
          <Text
            accessibilityRole="header"
            style={[theme.text.title, { color: theme.color.ink }]}
          >
            {t("account.health.title")}
          </Text>
          <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
            {t("account.health.intro")}
          </Text>
        </View>

        <View style={group}>
          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              gap: theme.space.md,
              minHeight: 60,
              paddingHorizontal: theme.space.lg,
              paddingVertical: 10,
            }}
          >
            <View
              style={{
                alignItems: "center",
                backgroundColor: theme.color.surface,
                borderRadius: 8,
                height: 30,
                justifyContent: "center",
                width: 30,
              }}
            >
              <Icon name="heart" size={18} fill={theme.color.danger} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>
                {storeName()}
              </Text>
              <Text
                accessibilityLiveRegion="polite"
                style={[
                  theme.text.caption,
                  { color: theme.color.inkSecondary },
                ]}
              >
                {busy ? t("account.health.reading") : describe(outcome)}
              </Text>
            </View>
            {connected && (
              <Icon
                name="check"
                size={18}
                weight="bold"
                color={theme.color.positiveText}
              />
            )}
          </View>
          <View style={{ paddingLeft: theme.space.lg }}>
            <Tap
              onPress={() => {
                setBusy(true);
                void runSync(!linked);
              }}
              disabled={busy || (!available && outcome !== null)}
              dim={!busy}
              accessibilityLabel={
                linked
                  ? t("account.health.syncNow")
                  : t("account.health.connect")
              }
              accessibilityState={{
                busy,
                disabled: busy || (!available && outcome !== null),
              }}
              style={{
                alignItems: "center",
                borderTopColor: theme.color.line,
                borderTopWidth: StyleSheet.hairlineWidth,
                flexDirection: "row",
                gap: theme.space.sm,
                minHeight: 48,
                paddingRight: theme.space.lg,
              }}
            >
              <Text
                style={[
                  theme.text.body,
                  { color: theme.color.accentText, flex: 1 },
                ]}
              >
                {linked
                  ? t("account.health.syncNow")
                  : t("account.health.connect")}
              </Text>
              {busy && <ActivityIndicator color={theme.color.accent} />}
            </Tap>
          </View>
        </View>

        <View style={{ gap: 6 }}>
          <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>
            {t("account.health.reads")}
          </Eyebrow>
          <View style={group}>
            {READ_ROWS.map((row, index) => (
              <View
                key={row.key}
                style={{
                  alignItems: "center",
                  flexDirection: "row",
                  paddingLeft: theme.space.lg,
                }}
              >
                <View
                  style={{
                    alignItems: "center",
                    backgroundColor: theme.color.accent,
                    borderRadius: 8,
                    height: 30,
                    justifyContent: "center",
                    width: 30,
                  }}
                >
                  <Svg
                    width={18}
                    height={18}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke={theme.color.onPrimary}
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <Path d={row.path} />
                  </Svg>
                </View>
                {/* Indented like a system list, so the rule starts under the label. */}
                <View
                  style={{
                    alignItems: "center",
                    borderTopColor: theme.color.line,
                    borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
                    flex: 1,
                    flexDirection: "row",
                    gap: theme.space.md,
                    marginLeft: theme.space.md,
                    minHeight: 52,
                    paddingRight: theme.space.lg,
                  }}
                >
                  <Text
                    style={[
                      theme.text.body,
                      {
                        color: switchable
                          ? theme.color.ink
                          : theme.color.inkTertiary,
                        flex: 1,
                      },
                    ]}
                  >
                    {t(`account.health.rows.${row.key}`)}
                  </Text>
                  <Switch
                    value={switchable && preferences[row.key]}
                    disabled={!switchable}
                    onValueChange={() => {
                      void toggle(row.key);
                    }}
                    accessibilityLabel={t(`account.health.rows.${row.key}`)}
                    trackColor={{
                      false: theme.color.line,
                      true: theme.color.primaryFill,
                    }}
                  />
                </View>
              </View>
            ))}
          </View>
          <Text
            style={[
              theme.text.caption,
              {
                color: theme.color.inkSecondary,
                paddingHorizontal: theme.space.lg,
              },
            ]}
          >
            {t("account.health.sources", { store: storeName() })}
          </Text>
        </View>
      </ScrollView>
    </View>
  );
};

/** Only iOS has a store to connect; a link that lands here elsewhere goes home. */
const HealthSettingsRoute = () => {
  if (!healthStoreOffered()) {
    return <Redirect href="/" />;
  }

  return <HealthSettingsScreen />;
};

export default HealthSettingsRoute;
