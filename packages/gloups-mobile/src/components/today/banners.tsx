import type { DaySummary } from "@gloups/contracts";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Alert, Text, View } from "react-native";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Tap } from "@/components/tap";
import { formatKcal } from "@/lib/format";
import type { DroppedEntry } from "@/queue/pending";
import type { Trouble } from "@/store/day";
import type { Theme } from "@/theme/tokens";
import { useTheme } from "@/theme/use-theme";

/** The style every banner above the ring shares. */
const bannerStyle = (theme: Theme) =>
  ({
    alignItems: "center",
    backgroundColor: theme.color.card,
    borderRadius: theme.radius.card,
    flexDirection: "row",
    gap: theme.space.md,
    marginHorizontal: theme.space.screen,
    marginTop: theme.space.md,
    paddingLeft: theme.space.lg,
    paddingRight: theme.space.sm,
    paddingVertical: theme.space.md,
  }) as const;

/** The day could not be read and nothing was kept of it: why, and a way to try again. */
export const TodayTrouble = ({
  trouble,
  onRetry,
}: {
  trouble: Trouble | null;
  onRetry: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <View
      style={{
        alignItems: "center",
        gap: 16,
        paddingHorizontal: 30,
        paddingTop: 120,
      }}
    >
      <Text
        style={[
          theme.text.heading,
          { color: theme.color.ink, textAlign: "center" },
        ]}
      >
        {t("home.today.trouble.title")}
      </Text>
      {/* Which of the three it is decides what the person can do about it. */}
      <Text
        style={[
          theme.text.bodyStrong,
          { color: theme.color.inkSecondary, textAlign: "center" },
        ]}
      >
        {t(`home.today.trouble.${trouble ?? "unknown"}`)}
      </Text>
      <Button label={t("common.retry")} variant="secondary" onPress={onRetry} />
    </View>
  );
};

/** The day on screen is the one kept from before: why it may be out of date. */
export const StaleBanner = ({ trouble }: { trouble: Trouble | null }) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <View style={bannerStyle(theme)}>
      <Icon name="offline" size={20} color={theme.color.inkSecondary} />
      <View style={{ flex: 1, gap: 1, paddingRight: theme.space.sm }}>
        <Text style={[theme.text.label, { color: theme.color.ink }]}>
          {trouble === "network"
            ? t("home.today.stale.offlineTitle")
            : t("home.today.stale.serverTitle")}
        </Text>
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {trouble === "network"
            ? t("home.today.stale.offlineBody")
            : t("home.today.stale.serverBody")}
        </Text>
      </View>
    </View>
  );
};

/** Meals still waiting in the queue, with a way to send them now or give up on them. */
export const PendingBanner = ({
  count,
  onSend,
  onForget,
}: {
  count: number;
  onSend: () => void;
  onForget: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  if (count <= 0) {
    return null;
  }

  return (
    <View style={bannerStyle(theme)}>
      <Icon name="clock" size={20} color={theme.color.inkSecondary} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[theme.text.label, { color: theme.color.ink }]}>
          {t("home.today.pending.title", { count })}
        </Text>
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {count === 1
            ? t("home.today.pending.bodyOne")
            : t("home.today.pending.bodyMany")}
        </Text>
      </View>
      {/* A banner that only waits is a banner nobody can do anything
          about: sending again, or giving up, are both a tap away. */}
      <Tap
        onPress={onSend}
        accessibilityLabel={t("home.today.pending.sendNow")}
        style={{
          justifyContent: "center",
          minHeight: 44,
          paddingHorizontal: theme.space.sm,
        }}
      >
        <Text style={[theme.text.meta, { color: theme.color.accentText }]}>
          {t("home.today.pending.send")}
        </Text>
      </Tap>
      <Tap
        onPress={() =>
          Alert.alert(
            t("home.today.pending.forgetTitle"),
            t("home.today.pending.forgetMessage"),
            [
              { style: "cancel", text: t("common.cancel") },
              {
                onPress: onForget,
                style: "destructive",
                text: t("home.today.pending.forget"),
              },
            ]
          )
        }
        accessibilityLabel={t("home.today.pending.forgetLabel")}
        style={{
          justifyContent: "center",
          minHeight: 44,
          paddingHorizontal: theme.space.sm,
        }}
      >
        <Text style={[theme.text.meta, { color: theme.color.inkSecondary }]}>
          {t("home.today.pending.forget")}
        </Text>
      </Tap>
    </View>
  );
};

/** Meals the queue had to drop, and why, until the person has seen it. */
export const DroppedBanner = ({
  dropped,
  onDismiss,
}: {
  dropped: DroppedEntry[];
  onDismiss: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  if (dropped.length === 0) {
    return null;
  }

  return (
    <View style={bannerStyle(theme)}>
      <Icon name="warning" size={20} color={theme.color.inkSecondary} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[theme.text.label, { color: theme.color.ink }]}>
          {dropped.length === 1
            ? t("home.today.dropped.titleOne")
            : t("home.today.dropped.titleMany", {
                count: dropped.length,
              })}
        </Text>
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {dropped.length === 1
            ? t("home.today.dropped.bodyOne", {
                reason:
                  dropped[0].reason === "expired"
                    ? t("home.today.dropped.expired")
                    : t("home.today.dropped.refused"),
              })
            : t("home.today.dropped.bodyMany")}
        </Text>
      </View>
      <Tap
        onPress={onDismiss}
        style={{
          justifyContent: "center",
          minHeight: 44,
          paddingHorizontal: theme.space.sm,
        }}
      >
        <Text style={[theme.text.meta, { color: theme.color.accentText }]}>
          {t("home.today.dropped.gotIt")}
        </Text>
      </Tap>
    </View>
  );
};

/** One row toward the kitchen tab when the evening is still a question. */
export const EveningOffer = ({ summary }: { summary: DaySummary }) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <Tap
      onPress={() => router.push("/cuisine")}
      accessibilityLabel={t("home.today.evening.label")}
      style={[bannerStyle(theme), { minHeight: 64 }]}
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
        <Icon name="forkKnife" size={16} color={theme.color.onPrimary} />
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[theme.text.label, { color: theme.color.ink }]}>
          {t("home.today.evening.title")}
        </Text>
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {t("home.today.evening.body", {
            kcal: formatKcal(summary.remainingKcal),
          })}
        </Text>
      </View>
      <Text style={[theme.text.meta, { color: theme.color.accentText }]}>
        {t("home.today.evening.see")}
      </Text>
      <Icon
        name="chevron"
        size={13}
        weight="bold"
        color={theme.color.inkTertiary}
      />
    </Tap>
  );
};

/** A counter that talks every day is noise; it matters at the end. */
export const QuotaLink = ({ quota }: { quota: string | null }) => {
  const theme = useTheme();
  const { t } = useTranslation();

  if (quota === null) {
    return null;
  }

  return (
    <Tap
      onPress={() =>
        router.push({ params: { reason: "low" }, pathname: "/paywall" })
      }
      accessibilityLabel={t("home.today.quota.label", { quota })}
      style={{
        justifyContent: "center",
        minHeight: 44,
        paddingHorizontal: 2 * theme.space.screen,
      }}
    >
      <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
        {`${quota}. `}
        <Text style={[theme.text.meta, { color: theme.color.accentText }]}>
          {t("home.today.quota.see")}
        </Text>
      </Text>
    </Tap>
  );
};
