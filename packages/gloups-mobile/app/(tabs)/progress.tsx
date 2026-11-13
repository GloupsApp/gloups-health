import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { Button } from "@/components/button";
import { CoachButton } from "@/components/coach-button";
import { Icon } from "@/components/icon";
import type { IconName } from "@/components/icon";
import { Macros } from "@/components/progress/macros";
import { Summary } from "@/components/progress/summary";
import { Week } from "@/components/progress/week";
import { WeighIns } from "@/components/progress/weigh-ins";
import { Why } from "@/components/progress/why";
import { formatKcal } from "@/lib/format";
import { useMeStore } from "@/store/me";
import { useProgressStore } from "@/store/progress";
import { useWeightsStore } from "@/store/weights";
import { useTheme } from "@/theme/use-theme";

type Section = "week" | "why" | "weighIns";

/** One row of the group under the summary; it opens its content in place, one at a time. */
const Fold = ({
  section,
  icon,
  label,
  value,
  open,
  first = false,
  onToggle,
  children,
}: {
  section: Section;
  icon: IconName;
  label: string;
  value: string;
  open: boolean;
  first?: boolean;
  onToggle: (section: Section) => void;
  children: ReactNode;
}) => {
  const theme = useTheme();

  return (
    <View>
      {!first && (
        <View
          style={{
            backgroundColor: theme.color.line,
            height: StyleSheet.hairlineWidth,
            marginLeft: 46,
          }}
        />
      )}
      <Pressable
        onPress={() => onToggle(section)}
        accessibilityRole="button"
        accessibilityLabel={value === "" ? label : `${label}, ${value}`}
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [
          {
            alignItems: "center",
            flexDirection: "row",
            gap: 10,
            minHeight: 48,
            paddingLeft: theme.space.lg,
            paddingRight: 14,
          },
          pressed && { backgroundColor: theme.color.surface },
        ]}
      >
        <Icon name={icon} size={20} color={theme.color.inkSecondary} />
        <Text
          numberOfLines={1}
          style={[theme.text.body, { color: theme.color.ink, flex: 1 }]}
        >
          {label}
        </Text>
        {value !== "" && (
          <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
            {value}
          </Text>
        )}
        <View style={{ transform: [{ rotate: open ? "90deg" : "0deg" }] }}>
          <Icon
            name="chevron"
            size={14}
            weight="bold"
            color={theme.color.inkTertiary}
          />
        </View>
      </Pressable>
      {open && children}
    </View>
  );
};

/**
 * Answers one question first, whether it works and when the goal is reached,
 * with the weigh-in at hand; the week, the why and the readings wait one tap below.
 */
const ProgressScreen = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const { status, progress, load } = useProgressStore();
  const profile = useMeStore((state) => state.profile);
  const loadWeights = useWeightsStore((state) => state.load);
  const weighIns = useWeightsStore((state) => state.weights.length);
  const [open, setOpen] = useState<Section | null>(null);

  const toggle = useCallback(
    (section: Section) => setOpen((was) => (was === section ? null : section)),
    []
  );

  const targets = useMemo(
    () => ({
      carbTargetG: profile?.carbTargetG ?? 0,
      fatTargetG: profile?.fatTargetG ?? 0,
      fiberTargetG: profile?.fiberTargetG ?? 0,
      proteinTargetG: profile?.proteinTargetG ?? 0,
    }),
    [profile]
  );

  // On every visit and after every weigh-in: a profile saved or a reading taken
  // elsewhere moves the target, the trend and the profile's own macros.
  const reload = useCallback(() => {
    void load();
    void loadWeights();
    void useMeStore.getState().load();
  }, [load, loadWeights]);

  useFocusEffect(reload);

  // Only a pull spins: a refresh started elsewhere would push the screen down and back.
  const [refreshing, setRefreshing] = useState(false);

  const pull = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([load(), loadWeights(), useMeStore.getState().load()]);
    setRefreshing(false);
  }, [load, loadWeights]);

  if (!progress) {
    return (
      <View
        style={{
          alignItems: "center",
          backgroundColor: theme.color.background,
          flex: 1,
          justifyContent: "center",
        }}
      >
        {status === "offline" || status === "error" ? (
          <View
            style={{ alignItems: "center", gap: 14, paddingHorizontal: 30 }}
          >
            <Text
              style={[
                theme.text.body,
                { color: theme.color.inkSecondary, textAlign: "center" },
              ]}
            >
              {status === "offline"
                ? t("home.progress.screen.offline")
                : t("home.progress.screen.error")}
            </Text>
            <Button
              label={t("common.retry")}
              variant="secondary"
              onPress={reload}
            />
          </View>
        ) : (
          <ActivityIndicator color={theme.color.accent} />
        )}
      </View>
    );
  }

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: theme.color.background, flex: 1 }}
      contentContainerStyle={{
        paddingBottom: 32,
        paddingHorizontal: theme.space.screen,
      }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            void pull();
          }}
          tintColor={theme.color.accent}
        />
      }
    >
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: theme.space.sm,
        }}
      >
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          style={[theme.text.title, { color: theme.color.ink, flex: 1 }]}
        >
          {t("home.progress.screen.title")}
        </Text>
        <CoachButton />
      </View>
      {(status === "offline" || status === "error") && (
        <View
          style={{
            backgroundColor: theme.color.surface,
            borderRadius: theme.radius.tile,
            marginTop: 12,
            paddingHorizontal: 16,
            paddingVertical: 12,
          }}
        >
          <Text
            style={[theme.text.caption, { color: theme.color.inkOnSurface }]}
          >
            {status === "offline"
              ? t("home.progress.screen.staleOffline")
              : t("home.progress.screen.staleServer")}
          </Text>
        </View>
      )}

      <View style={{ marginTop: 12 }}>
        <Summary progress={progress} onWeighed={reload} />
      </View>

      <View
        style={{
          backgroundColor: theme.color.card,
          borderCurve: "continuous",
          borderRadius: theme.radius.card,
          marginTop: 12,
          overflow: "hidden",
        }}
      >
        <Fold
          section="week"
          icon="calendar"
          label={t("home.progress.screen.week")}
          value={
            progress.week.averageKcal > 0
              ? t("home.progress.screen.perDay", {
                  kcal: formatKcal(progress.week.averageKcal),
                })
              : ""
          }
          open={open === "week"}
          first
          onToggle={toggle}
        >
          <Week progress={progress} />
          <Macros progress={progress} targets={targets} />
        </Fold>
        {(progress.balance !== null ||
          progress.hunger.answered > 0 ||
          progress.corrections !== null) && (
          <Fold
            section="why"
            icon="info"
            label={t("home.progress.screen.why")}
            value=""
            open={open === "why"}
            onToggle={toggle}
          >
            <Why progress={progress} />
          </Fold>
        )}
        {weighIns > 0 && (
          <Fold
            section="weighIns"
            icon="list"
            label={t("home.progress.screen.weighIns")}
            value={String(weighIns)}
            open={open === "weighIns"}
            onToggle={toggle}
          >
            <WeighIns />
          </Fold>
        )}
      </View>
    </ScrollView>
  );
};

export default ProgressScreen;
