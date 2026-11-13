import type { NutrientKey } from "@gloups/contracts";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/Button";
import { Eyebrow } from "@/components/Eyebrow";
import { Icon } from "@/components/Icon";
import { SheetHeader } from "@/components/SheetHeader";
import { Tap } from "@/components/Tap";
import { formatDecimal } from "@/i18n/format";
import { NUTRIENT_SCALE } from "@/lib/nutrients";
import { useProductStore } from "@/store/product";
import { useTheme } from "@/theme/useTheme";

const LEVEL_WORD = {
  low: "details.nutrient.level.low",
  moderate: "details.nutrient.level.moderate",
  high: "details.nutrient.level.high",
} as const;
const THUMB = 22;

/**
 * Why a nutrient was called high or low, with the two marks it was judged
 * against and where this product sits between them.
 */
export default function NutrientScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { key } = useLocalSearchParams<{ key: string }>();
  const product = useProductStore((state) => state.product);
  const [explained, setExplained] = useState(false);

  const finding = product?.nutrients.find((one) => one.key === key) ?? null;

  if (product === null || finding === null) {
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
          {t("details.nutrient.missing")}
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

  const nutrient = finding.key as NutrientKey;
  const scale = NUTRIENT_SCALE[nutrient];
  const beneficial = nutrient === "fiber" || nutrient === "protein";
  // Text colours: the bands keep the lighter fills.
  const colour =
    finding.tone === "bad"
      ? theme.color.danger
      : finding.tone === "watch"
        ? theme.color.accentText
        : theme.color.positiveText;
  const word = t(
    beneficial && finding.level !== "low"
      ? finding.level === "high"
        ? "details.nutrient.level.rich"
        : "details.nutrient.level.source"
      : LEVEL_WORD[finding.level]
  );
  const value = formatDecimal(Math.round(finding.value * 10) / 10);
  const unit = nutrient === "energy" ? "cal" : "g";

  // The scale runs to half again the upper mark, so a product past it still shows.
  const span = scale.high * 1.5;
  const position = Math.min(1, finding.value / span);
  const bands = [
    {
      share: scale.low / span,
      fill: beneficial ? theme.color.track : theme.color.positive,
      word: beneficial ? "" : t("details.nutrient.level.low"),
    },
    {
      share: (scale.high - scale.low) / span,
      fill: theme.color.accent,
      word: t(
        beneficial
          ? "details.nutrient.level.source"
          : "details.nutrient.level.moderate"
      ),
    },
    {
      share: 1 - scale.high / span,
      fill: beneficial ? theme.color.positive : theme.color.danger,
      word: t(
        beneficial
          ? "details.nutrient.level.rich"
          : "details.nutrient.level.high"
      ),
    },
  ];
  const marks = [scale.low, scale.high];

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <SheetHeader onClose={() => router.back()} />

      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: theme.space.screen,
          paddingBottom: insets.bottom + 24,
        }}
      >
        <View style={{ paddingHorizontal: theme.space.xs }}>
          <Text
            numberOfLines={1}
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {product.name}
          </Text>
          <Text
            accessibilityRole="header"
            style={[theme.text.title, { color: theme.color.ink }]}
          >
            {t(`details.nutrients.label.${nutrient}`)}
          </Text>
        </View>

        <View
          accessible
          accessibilityLabel={t("details.nutrient.summaryLabel", {
            value,
            unit: t(
              unit === "cal"
                ? "details.nutrient.calories"
                : "details.nutrient.grams"
            ),
            level: word,
            low: formatDecimal(scale.low),
            high: formatDecimal(scale.high),
            scaleUnit:
              scale.unit === "energyShare"
                ? t("details.nutrient.energyShare")
                : scale.unit,
          })}
          style={{
            marginTop: theme.space.md,
            backgroundColor: theme.color.card,
            borderRadius: theme.radius.card,
            padding: theme.space.lg,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <View style={{ flexShrink: 1 }}>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                style={[theme.text.figureLarge, { color: theme.color.ink }]}
              >{`${value} ${unit}`}</Text>
              <Text
                style={[
                  theme.text.caption,
                  { color: theme.color.inkSecondary },
                ]}
              >
                {t("details.nutrient.per100g")}
              </Text>
            </View>
            <View
              style={{
                backgroundColor: theme.color.surface,
                borderRadius: theme.radius.pill,
                paddingHorizontal: 11,
                paddingVertical: 5,
              }}
            >
              <Text style={[theme.text.meta, { color: colour }]}>{word}</Text>
            </View>
          </View>

          <View
            style={{ marginTop: 22, height: THUMB, justifyContent: "center" }}
          >
            <View
              style={{
                height: 8,
                borderRadius: 4,
                overflow: "hidden",
                flexDirection: "row",
              }}
            >
              {bands.map((band, index) => (
                <View
                  key={index}
                  style={{
                    width: `${band.share * 100}%`,
                    backgroundColor: band.fill,
                  }}
                />
              ))}
            </View>
            <View
              style={{
                position: "absolute",
                left: `${position * 100}%`,
                width: THUMB,
                height: THUMB,
                marginLeft: -THUMB / 2,
                borderRadius: THUMB / 2,
                backgroundColor: theme.color.card,
                borderWidth: 0.5,
                borderColor: theme.color.line,
                shadowColor: "#000000",
                shadowOpacity: 0.25,
                shadowRadius: 3,
                shadowOffset: { width: 0, height: 1 },
              }}
            />
          </View>

          <View style={{ height: 18, marginTop: 6 }}>
            {marks.map((mark) => (
              <Text
                key={mark}
                style={[
                  theme.text.caption,
                  {
                    fontSize: 12,
                    position: "absolute",
                    left: `${(mark / span) * 100}%`,
                    transform: [{ translateX: "-50%" }],
                    color: theme.color.inkSecondary,
                  },
                ]}
              >
                {`${formatDecimal(mark)}\u00a0${scale.unit === "energyShare" ? "%" : scale.unit}`}
              </Text>
            ))}
          </View>
          <View style={{ flexDirection: "row", marginTop: 2 }}>
            {bands.map((band, index) => (
              <Text
                key={index}
                style={[
                  theme.text.caption,
                  {
                    fontSize: 12,
                    width: `${band.share * 100}%`,
                    textAlign: "center",
                    color: theme.color.inkSecondary,
                  },
                ]}
              >
                {band.word}
              </Text>
            ))}
          </View>
        </View>

        <Text
          style={[
            theme.text.caption,
            {
              marginTop: 6,
              marginHorizontal: theme.space.lg,
              color: theme.color.inkSecondary,
            },
          ]}
        >
          {t("details.nutrient.source")}
        </Text>

        <Eyebrow
          style={{
            marginTop: theme.space.xl,
            marginBottom: 6,
            marginHorizontal: theme.space.lg,
          }}
        >
          {t("details.nutrient.why")}
        </Eyebrow>
        <View
          style={{
            backgroundColor: theme.color.card,
            borderRadius: theme.radius.card,
            padding: theme.space.lg,
          }}
        >
          <Text style={[theme.text.body, { color: theme.color.ink }]}>
            {t(`details.nutrients.what.${nutrient}`)}
          </Text>
        </View>

        <View
          style={{
            marginTop: theme.space.md,
            backgroundColor: theme.color.card,
            borderRadius: theme.radius.card,
            paddingHorizontal: theme.space.lg,
          }}
        >
          <Tap
            dim={false}
            onPress={() => setExplained((was) => !was)}
            accessibilityState={{ expanded: explained }}
            style={{
              minHeight: 48,
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
            }}
          >
            <Text
              style={[theme.text.body, { flex: 1, color: theme.color.ink }]}
            >
              {t(
                beneficial
                  ? "details.nutrient.officialThresholds"
                  : "details.nutrient.scale"
              )}
            </Text>
            <View
              style={{ transform: [{ rotate: explained ? "90deg" : "0deg" }] }}
            >
              <Icon
                name="chevron"
                size={14}
                weight="bold"
                color={theme.color.inkTertiary}
              />
            </View>
          </Tap>
          {explained && (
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
              {t(
                beneficial
                  ? "details.nutrient.thresholdsBeneficial"
                  : nutrient === "energy"
                    ? "details.nutrient.thresholdsEnergy"
                    : "details.nutrient.thresholdsFsa"
              )}
            </Text>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
