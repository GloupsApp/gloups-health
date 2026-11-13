import type { NutrientFinding, NutrientKey } from "@gloups/contracts";
import { router, useLocalSearchParams } from "expo-router";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { Eyebrow } from "@/components/eyebrow";
import { Icon } from "@/components/icon";
import { SheetHeader } from "@/components/sheet-header";
import { Tap } from "@/components/tap";
import { formatDecimal } from "@/i18n/format";
import { NUTRIENT_SCALE } from "@/lib/nutrients";
import { useProductStore } from "@/store/product";
import type { Theme } from "@/theme/tokens";
import { useTheme } from "@/theme/use-theme";

const LEVEL_WORD = {
  high: "details.nutrient.level.high",
  low: "details.nutrient.level.low",
  moderate: "details.nutrient.level.moderate",
} as const;

const THUMB = 22;

/** Text colours: the bands keep the lighter fills. */
const toneColour = (tone: NutrientFinding["tone"], theme: Theme) => {
  if (tone === "bad") {
    return theme.color.danger;
  }

  return tone === "watch" ? theme.color.accentText : theme.color.positiveText;
};

/** Fibre and protein are good to have: their upper levels read as a source and as rich. */
const levelWord = (beneficial: boolean, level: NutrientFinding["level"]) => {
  if (!beneficial || level === "low") {
    return LEVEL_WORD[level];
  }

  return level === "high"
    ? "details.nutrient.level.rich"
    : "details.nutrient.level.source";
};

/** Where the thresholds come from, for this nutrient. */
const thresholdsText = (beneficial: boolean, nutrient: NutrientKey) => {
  if (beneficial) {
    return "details.nutrient.thresholdsBeneficial";
  }

  return nutrient === "energy"
    ? "details.nutrient.thresholdsEnergy"
    : "details.nutrient.thresholdsFsa";
};

/** The three bands of the scale, below the low mark, between the marks, and past the high one. */
const scaleBands = ({
  beneficial,
  scale,
  span,
  t,
  theme,
}: {
  beneficial: boolean;
  scale: { high: number; low: number };
  span: number;
  t: TFunction;
  theme: Theme;
}) => [
  {
    fill: beneficial ? theme.color.track : theme.color.positive,
    share: scale.low / span,
    word: beneficial ? "" : t("details.nutrient.level.low"),
  },
  {
    fill: theme.color.accent,
    share: (scale.high - scale.low) / span,
    word: t(
      beneficial
        ? "details.nutrient.level.source"
        : "details.nutrient.level.moderate"
    ),
  },
  {
    fill: beneficial ? theme.color.positive : theme.color.danger,
    share: 1 - scale.high / span,
    word: t(
      beneficial ? "details.nutrient.level.rich" : "details.nutrient.level.high"
    ),
  },
];

/**
 * Why a nutrient was called high or low, with the two marks it was judged
 * against and where this product sits between them.
 */
const NutrientScreen = () => {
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

  const nutrient = finding.key;
  const scale = NUTRIENT_SCALE[nutrient];
  const beneficial = nutrient === "fiber" || nutrient === "protein";

  const colour = toneColour(finding.tone, theme);

  const word = t(levelWord(beneficial, finding.level));

  const value = formatDecimal(Math.round(finding.value * 10) / 10);
  const unit = nutrient === "energy" ? "cal" : "g";

  // The scale runs to half again the upper mark, so a product past it still shows.
  const span = scale.high * 1.5;
  const position = Math.min(1, finding.value / span);

  const bands = scaleBands({ beneficial, scale, span, t, theme });

  const marks = [scale.low, scale.high];

  return (
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <SheetHeader onClose={() => router.back()} />

      <ScrollView
        contentContainerStyle={{
          paddingBottom: insets.bottom + 24,
          paddingHorizontal: theme.space.screen,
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
            high: formatDecimal(scale.high),
            level: word,
            low: formatDecimal(scale.low),
            scaleUnit:
              scale.unit === "energyShare"
                ? t("details.nutrient.energyShare")
                : scale.unit,
            unit: t(
              unit === "cal"
                ? "details.nutrient.calories"
                : "details.nutrient.grams"
            ),
            value,
          })}
          style={{
            backgroundColor: theme.color.card,
            borderRadius: theme.radius.card,
            marginTop: theme.space.md,
            padding: theme.space.lg,
          }}
        >
          <View
            style={{
              alignItems: "flex-start",
              flexDirection: "row",
              gap: 12,
              justifyContent: "space-between",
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
            style={{ height: THUMB, justifyContent: "center", marginTop: 22 }}
          >
            <View
              style={{
                borderRadius: 4,
                flexDirection: "row",
                height: 8,
                overflow: "hidden",
              }}
            >
              {bands.map((band, index) => (
                <View
                  key={index}
                  style={{
                    backgroundColor: band.fill,
                    width: `${band.share * 100}%`,
                  }}
                />
              ))}
            </View>
            <View
              style={{
                backgroundColor: theme.color.card,
                borderColor: theme.color.line,
                borderRadius: THUMB / 2,
                borderWidth: 0.5,
                height: THUMB,
                left: `${position * 100}%`,
                marginLeft: -THUMB / 2,
                position: "absolute",
                shadowColor: "#000000",
                shadowOffset: { height: 1, width: 0 },
                shadowOpacity: 0.25,
                shadowRadius: 3,
                width: THUMB,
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
                    color: theme.color.inkSecondary,
                    fontSize: 12,
                    left: `${(mark / span) * 100}%`,
                    position: "absolute",
                    transform: [{ translateX: "-50%" }],
                  },
                ]}
              >
                {`${formatDecimal(mark)}\u00A0${scale.unit === "energyShare" ? "%" : scale.unit}`}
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
                    color: theme.color.inkSecondary,
                    fontSize: 12,
                    textAlign: "center",
                    width: `${band.share * 100}%`,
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
              color: theme.color.inkSecondary,
              marginHorizontal: theme.space.lg,
              marginTop: 6,
            },
          ]}
        >
          {t("details.nutrient.source")}
        </Text>

        <Eyebrow
          style={{
            marginBottom: 6,
            marginHorizontal: theme.space.lg,
            marginTop: theme.space.xl,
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
            backgroundColor: theme.color.card,
            borderRadius: theme.radius.card,
            marginTop: theme.space.md,
            paddingHorizontal: theme.space.lg,
          }}
        >
          <Tap
            dim={false}
            onPress={() => setExplained((was) => !was)}
            accessibilityState={{ expanded: explained }}
            style={{
              alignItems: "center",
              flexDirection: "row",
              gap: 10,
              minHeight: 48,
            }}
          >
            <Text
              style={[theme.text.body, { color: theme.color.ink, flex: 1 }]}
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
                  color: theme.color.inkSecondary,
                  paddingBottom: 14,
                },
              ]}
            >
              {t(thresholdsText(beneficial, nutrient))}
            </Text>
          )}
        </View>
      </ScrollView>
    </View>
  );
};

export default NutrientScreen;
