import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/Button";
import { Eyebrow } from "@/components/Eyebrow";
import { Icon } from "@/components/Icon";
import { SheetHeader } from "@/components/SheetHeader";
import { Tap } from "@/components/Tap";
import { formatKcal, formatMealType } from "@/lib/format";
import { MACROS } from "@/lib/macros";
import { useDayStore } from "@/store/day";
import { useTheme } from "@/theme/useTheme";

export default function MacroScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { key } = useLocalSearchParams<{ key: string }>();
  const summary = useDayStore((state) => state.summary);
  const [opened, setOpened] = useState<"what" | "where" | null>(null);

  const macro = MACROS.find((candidate) => candidate.key === key);
  // Only reachable from the day screen, so the day is loaded; a cold deep link
  // gets a way out rather than a blank sheet.
  if (macro === undefined || summary === null) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.color.background,
          alignItems: "center",
          justifyContent: "center",
          padding: 30,
          gap: 16,
        }}
      >
        <Text
          style={[
            theme.text.body,
            { textAlign: "center", color: theme.color.inkSecondary },
          ]}
        >
          {t("details.macro.missing")}
        </Text>
        <Button
          label={t("common.close")}
          variant="secondary"
          size="compact"
          onPress={() => router.back()}
        />
      </View>
    );
  }

  const { consumedG, targetG } = summary[macro.key];
  const remaining = Math.round(targetG - consumedG);
  const ratio = targetG > 0 ? Math.min(1, consumedG / targetG) : 0;
  const color = theme.color[macro.key];
  // The fill is too light to read as text on a card; its darker twin is not.
  const ink = theme.color[`${macro.key}Text`];

  const contributors = summary.meals
    .filter((meal) => meal.status === "analyzed" && meal[`${macro.key}G`] > 0)
    .sort((a, b) => b[`${macro.key}G`] - a[`${macro.key}G`]);
  const rowSeparator = {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.color.line,
  } as const;

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <SheetHeader onClose={() => router.back()} />

      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: theme.space.screen,
          paddingBottom: insets.bottom + 24,
        }}
      >
        <View
          accessible
          accessibilityLabel={t("details.macro.summaryLabel", {
            label: macro.label,
            consumed: Math.round(consumedG),
            target: Math.round(targetG),
          })}
          style={{
            gap: 2,
            backgroundColor: theme.color.card,
            borderRadius: theme.radius.card,
            padding: theme.space.lg,
          }}
        >
          <Text
            accessibilityRole="header"
            style={[theme.text.heading, { color: theme.color.ink }]}
          >
            {macro.label}
          </Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            style={[theme.text.body, { color: theme.color.inkSecondary }]}
          >
            <Text style={[theme.text.figureLarge, { color: ink }]}>
              {Math.round(consumedG)}
            </Text>
            {` / ${Math.round(targetG)}\u00a0g`}
          </Text>
          <View
            style={{
              height: 6,
              marginTop: 4,
              borderRadius: 3,
              backgroundColor: theme.color.track,
              overflow: "hidden",
            }}
          >
            {ratio > 0 && (
              <View
                style={{
                  width: `${ratio * 100}%`,
                  height: "100%",
                  borderRadius: 3,
                  backgroundColor: color,
                }}
              />
            )}
          </View>
        </View>

        <Text
          style={[
            theme.text.caption,
            {
              marginTop: theme.space.sm,
              marginHorizontal: theme.space.lg,
              color: theme.color.inkSecondary,
            },
          ]}
        >
          {remaining > 0
            ? macro.kcalPerG === null
              ? t("details.macro.left", { grams: remaining })
              : t("details.macro.leftKcal", {
                  grams: remaining,
                  kcal: formatKcal(remaining * macro.kcalPerG),
                })
            : remaining === 0
              ? t("details.macro.reached")
              : t("details.macro.reachedOver", { grams: -remaining })}
        </Text>

        <View
          style={{
            marginTop: theme.space.xl,
            backgroundColor: theme.color.card,
            borderRadius: theme.radius.card,
            overflow: "hidden",
          }}
        >
          {(
            [
              { id: "what", label: t("details.macro.what"), text: macro.what },
              {
                id: "where",
                label: t("details.macro.where"),
                text: macro.where,
              },
            ] as const
          ).map((entry, index) => {
            const open = opened === entry.id;
            return (
              <View
                key={entry.id}
                style={[
                  { marginLeft: theme.space.lg, paddingRight: theme.space.lg },
                  index > 0 && rowSeparator,
                ]}
              >
                <Tap
                  dim={false}
                  onPress={() => setOpened(open ? null : entry.id)}
                  accessibilityState={{ expanded: open }}
                  style={{
                    minHeight: 48,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <Text
                    style={[
                      theme.text.body,
                      { flex: 1, color: theme.color.ink },
                    ]}
                  >
                    {entry.label}
                  </Text>
                  <View
                    style={{ transform: [{ rotate: open ? "90deg" : "0deg" }] }}
                  >
                    <Icon
                      name="chevron"
                      size={14}
                      weight="bold"
                      color={theme.color.inkTertiary}
                    />
                  </View>
                </Tap>
                {open && (
                  <Text
                    style={[
                      theme.text.label,
                      {
                        ...theme.font.body,
                        paddingBottom: 14,
                        color: theme.color.inkSecondary,
                      },
                    ]}
                  >
                    {entry.text}
                  </Text>
                )}
              </View>
            );
          })}
        </View>

        {contributors.length > 0 && (
          <>
            <Eyebrow
              style={{
                marginTop: theme.space.xl,
                marginBottom: 6,
                marginHorizontal: theme.space.lg,
              }}
            >
              {t("details.macro.sources")}
            </Eyebrow>
            <View
              style={{
                backgroundColor: theme.color.card,
                borderRadius: theme.radius.card,
                overflow: "hidden",
              }}
            >
              {contributors.map((meal, index) => {
                const grams = meal[`${macro.key}G`];
                return (
                  <Tap
                    key={meal.id}
                    dim={false}
                    onPress={() =>
                      router.replace({
                        pathname: "/meal/[id]",
                        params: { id: meal.id },
                      })
                    }
                    accessibilityLabel={t("details.macro.mealLabel", {
                      title: meal.title,
                      mealType: formatMealType(meal.mealType),
                      grams: Math.round(grams),
                    })}
                    style={[
                      {
                        marginLeft: theme.space.lg,
                        paddingRight: theme.space.lg,
                        paddingVertical: 11,
                        flexDirection: "row",
                        alignItems: "baseline",
                        gap: 10,
                      },
                      index > 0 && rowSeparator,
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[theme.text.body, { color: theme.color.ink }]}
                      >
                        {meal.title}
                      </Text>
                      <Text
                        style={[
                          theme.text.caption,
                          { color: theme.color.inkSecondary },
                        ]}
                      >
                        {formatMealType(meal.mealType)}
                      </Text>
                    </View>
                    <Text
                      style={[theme.text.bodyStrong, { color: ink }]}
                    >{`${Math.round(grams)}\u00a0g`}</Text>
                  </Tap>
                );
              })}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}
