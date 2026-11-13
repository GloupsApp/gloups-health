import { router, useLocalSearchParams } from "expo-router";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { Eyebrow } from "@/components/eyebrow";
import { Icon } from "@/components/icon";
import { SheetHeader } from "@/components/sheet-header";
import { Tap } from "@/components/tap";
import { formatKcal, formatMealType } from "@/lib/format";
import { MACROS } from "@/lib/macros";
import { sorted } from "@/lib/sorted";
import { useDayStore } from "@/store/day";
import { useTheme } from "@/theme/use-theme";

/** What is left of the macro today, in grams and, where it has calories, in kcal. */
const remainingLine = (
  remaining: number,
  kcalPerG: number | null,
  t: TFunction
): string => {
  if (remaining > 0) {
    return kcalPerG === null
      ? t("details.macro.left", { grams: remaining })
      : t("details.macro.leftKcal", {
          grams: remaining,
          kcal: formatKcal(remaining * kcalPerG),
        });
  }

  return remaining === 0
    ? t("details.macro.reached")
    : t("details.macro.reachedOver", { grams: -remaining });
};

const MacroScreen = () => {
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
          alignItems: "center",
          backgroundColor: theme.color.background,
          flex: 1,
          gap: 16,
          justifyContent: "center",
          padding: 30,
        }}
      >
        <Text
          style={[
            theme.text.body,
            { color: theme.color.inkSecondary, textAlign: "center" },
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

  const contributors = sorted(
    summary.meals.filter(
      (meal) => meal.status === "analyzed" && meal[`${macro.key}G`] > 0
    ),
    (a, b) => b[`${macro.key}G`] - a[`${macro.key}G`]
  );

  const rowSeparator = {
    borderTopColor: theme.color.line,
    borderTopWidth: StyleSheet.hairlineWidth,
  } as const;

  return (
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <SheetHeader onClose={() => router.back()} />

      <ScrollView
        contentContainerStyle={{
          paddingBottom: insets.bottom + 24,
          paddingHorizontal: theme.space.screen,
        }}
      >
        <View
          accessible
          accessibilityLabel={t("details.macro.summaryLabel", {
            consumed: Math.round(consumedG),
            label: macro.label,
            target: Math.round(targetG),
          })}
          style={{
            backgroundColor: theme.color.card,
            borderRadius: theme.radius.card,
            gap: 2,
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
            {` / ${Math.round(targetG)}\u00A0g`}
          </Text>
          <View
            style={{
              backgroundColor: theme.color.track,
              borderRadius: 3,
              height: 6,
              marginTop: 4,
              overflow: "hidden",
            }}
          >
            {ratio > 0 && (
              <View
                style={{
                  backgroundColor: color,
                  borderRadius: 3,
                  height: "100%",
                  width: `${ratio * 100}%`,
                }}
              />
            )}
          </View>
        </View>

        <Text
          style={[
            theme.text.caption,
            {
              color: theme.color.inkSecondary,
              marginHorizontal: theme.space.lg,
              marginTop: theme.space.sm,
            },
          ]}
        >
          {remainingLine(remaining, macro.kcalPerG, t)}
        </Text>

        <View
          style={{
            backgroundColor: theme.color.card,
            borderRadius: theme.radius.card,
            marginTop: theme.space.xl,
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
                    alignItems: "center",
                    flexDirection: "row",
                    gap: 10,
                    minHeight: 48,
                  }}
                >
                  <Text
                    style={[
                      theme.text.body,
                      { color: theme.color.ink, flex: 1 },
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
                        color: theme.color.inkSecondary,
                        paddingBottom: 14,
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
                marginBottom: 6,
                marginHorizontal: theme.space.lg,
                marginTop: theme.space.xl,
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
                        params: { id: meal.id },
                        pathname: "/meal/[id]",
                      })
                    }
                    accessibilityLabel={t("details.macro.mealLabel", {
                      grams: Math.round(grams),
                      mealType: formatMealType(meal.mealType),
                      title: meal.title,
                    })}
                    style={[
                      {
                        alignItems: "baseline",
                        flexDirection: "row",
                        gap: 10,
                        marginLeft: theme.space.lg,
                        paddingRight: theme.space.lg,
                        paddingVertical: 11,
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
                    >{`${Math.round(grams)}\u00A0g`}</Text>
                  </Tap>
                );
              })}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
};

export default MacroScreen;
