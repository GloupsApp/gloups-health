import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { formatKcal } from "@/lib/format";
import { useTheme } from "@/theme/use-theme";

export const Question = ({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: ReactNode;
}) => {
  const theme = useTheme();

  return (
    <View style={{ gap: theme.space.xl }}>
      <View style={{ gap: theme.space.xs, paddingHorizontal: theme.space.xs }}>
        <Text
          accessibilityRole="header"
          style={[theme.text.title, { color: theme.color.ink }]}
        >
          {title}
        </Text>
        <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
          {hint}
        </Text>
      </View>
      <View style={{ gap: theme.space.xl }}>{children}</View>
    </View>
  );
};

/** A grouped section, and under it what is wrong with its figures: a greyed button alone says nothing. */
export const Group = ({
  hints,
  children,
}: {
  hints: (string | null)[];
  children: ReactNode;
}) => {
  const theme = useTheme();

  return (
    <View style={{ gap: 6 }}>
      <View
        style={{
          backgroundColor: theme.color.card,
          borderRadius: theme.radius.card,
          overflow: "hidden",
        }}
      >
        {children}
      </View>
      {hints.map(
        (hint) =>
          hint !== null && (
            <Text
              key={hint}
              accessibilityLiveRegion="polite"
              style={[
                theme.text.caption,
                {
                  color: theme.color.danger,
                  paddingHorizontal: theme.space.lg,
                },
              ]}
            >
              {hint}
            </Text>
          )
      )}
    </View>
  );
};

/** Health, offered once: what it fills in, and the button that asks for it. */
export const HealthCard = ({
  asking,
  onConnect,
  onLater,
}: {
  asking: boolean;
  onConnect: () => void;
  onLater: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <View
      style={{
        backgroundColor: theme.color.card,
        borderRadius: theme.radius.card,
        gap: theme.space.md,
        padding: theme.space.lg,
      }}
    >
      <View style={{ flexDirection: "row", gap: theme.space.md }}>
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
          <Icon name="heart" fill={theme.color.danger} size={17} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>
            {t("account.onboarding.healthCard.title", {
              store: t("account.healthStore.ios"),
            })}
          </Text>
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {t("account.onboarding.healthCard.body")}
          </Text>
        </View>
      </View>
      <View style={{ flexDirection: "row", gap: theme.space.sm }}>
        <Button
          label={t("account.onboarding.healthCard.connect")}
          size="compact"
          loading={asking}
          onPress={onConnect}
        />
        <Button
          label={t("common.later")}
          size="compact"
          variant="ghost"
          disabled={asking}
          onPress={onLater}
        />
      </View>
    </View>
  );
};

/** The figure the three questions were for, before committing to it. */
export const BudgetPreview = ({
  budget,
  baseKcal,
}: {
  budget: number | null;
  baseKcal: number;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <View style={{ flex: 1 }} accessibilityLiveRegion="polite">
      <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
        {budget === null
          ? t("account.onboarding.dailyGoalWouldBe")
          : t("account.dailyGoal")}
      </Text>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
        style={[theme.text.figure, { color: theme.color.ink }]}
      >
        {formatKcal(budget ?? baseKcal)}
        <Text style={[theme.text.meta, { color: theme.color.inkSecondary }]}>
          {"\u00A0cal"}
        </Text>
      </Text>
    </View>
  );
};
