import type { ProductScore } from "@gloups/contracts";
import { router } from "expo-router";
import { memo, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Image, StyleSheet, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { fetchAlternatives } from "@/api/catalog";
import type { Alternative } from "@/api/catalog";
import { Eyebrow } from "@/components/eyebrow";
import { Icon } from "@/components/icon";
import { Tap } from "@/components/tap";
import { productRows } from "@/lib/nutrients";
import type { Row } from "@/lib/nutrients";
import { bandColor, bandLabel, bandText } from "@/lib/product";
import type { Product } from "@/store/product";
import type { Theme } from "@/theme/tokens";
import { useTheme } from "@/theme/use-theme";

/** The score on its ring, the arc as long as the mark. The scanner, the sheet and the session all draw it. */
const ScoreRingView = ({
  score,
  size,
  stroke,
  fontSize,
}: {
  score: ProductScore | null;
  size: number;
  stroke: number;
  fontSize: number;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const centre = size / 2;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;

  return (
    <View
      accessible
      accessibilityLabel={
        score === null
          ? t("logging.productVerdict.noScore")
          : t("logging.productVerdict.scoreLabel", {
              band: bandLabel(score.band),
              value: score.value,
            })
      }
      style={{
        alignItems: "center",
        height: size,
        justifyContent: "center",
        width: size,
      }}
    >
      <Svg width={size} height={size} style={{ position: "absolute" }}>
        <Circle
          cx={centre}
          cy={centre}
          r={radius}
          fill="none"
          stroke={theme.color.track}
          strokeWidth={stroke}
        />
        {score !== null && score.value > 0 && (
          <Circle
            cx={centre}
            cy={centre}
            r={radius}
            fill="none"
            stroke={bandColor(score.band, theme)}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${(circumference * score.value) / 100} ${circumference}`}
            transform={`rotate(-90 ${centre} ${centre})`}
          />
        )}
      </Svg>
      <Text
        maxFontSizeMultiplier={1}
        style={{
          ...theme.font.rounded,
          color: score === null ? theme.color.inkSecondary : theme.color.ink,
          fontSize,
        }}
      >
        {score?.value ?? "?"}
      </Text>
    </View>
  );
};

export const ScoreRing = memo(ScoreRingView);

/** The colour a finding's words take: red against, amber to watch, green in favour. */
const toneInk = (tone: Row["tone"], theme: Theme) => {
  if (tone === "bad") {
    return theme.color.danger;
  }

  return tone === "watch" ? theme.color.accentText : theme.color.positiveText;
};

/** The dot beside a finding, in the fill shade of the same three colours. */
const toneDot = (tone: Row["tone"], theme: Theme) => {
  if (tone === "bad") {
    return theme.color.danger;
  }

  return tone === "watch" ? theme.color.accent : theme.color.positive;
};

const FindingRow = ({ row, last }: { row: Row; last: boolean }) => {
  const theme = useTheme();
  const { t } = useTranslation();

  const ink = toneInk(row.tone, theme);
  const dot = toneDot(row.tone, theme);

  return (
    <Tap
      disabled={row.nutrient === null}
      dim={false}
      onPress={() =>
        router.push({
          params: { key: row.nutrient ?? "" },
          pathname: "/nutrient/[key]",
        })
      }
      accessibilityLabel={
        row.nutrient === null
          ? undefined
          : t("logging.productVerdict.learnMore", { title: row.title })
      }
      style={{
        alignItems: "center",
        flexDirection: "row",
        gap: theme.space.md,
        paddingLeft: theme.space.lg,
      }}
    >
      <View
        style={{ backgroundColor: dot, borderRadius: 4, height: 8, width: 8 }}
      />
      <View
        style={{
          alignItems: "center",
          borderBottomColor: theme.color.line,
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
          flex: 1,
          flexDirection: "row",
          gap: theme.space.sm,
          minHeight: 52,
          paddingRight: theme.space.lg,
          paddingVertical: 10,
        }}
      >
        <View style={{ flex: 1, gap: 1 }}>
          <Text style={[theme.text.body, { color: theme.color.ink }]}>
            {row.title}
          </Text>
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {row.detail}
          </Text>
        </View>
        {/* Two hex digits of alpha: a pale wash of the tone behind its own ink. */}
        <View
          style={{
            backgroundColor: `${dot}26`,
            borderRadius: theme.radius.pill,
            paddingHorizontal: 9,
            paddingVertical: 3,
          }}
        >
          <Text style={[theme.text.meta, { color: ink }]}>{row.level}</Text>
        </View>
        {row.nutrient !== null && (
          <Icon
            name="chevron"
            size={13}
            weight="bold"
            color={theme.color.inkTertiary}
          />
        )}
      </View>
    </Tap>
  );
};

const Group = ({ rows, title }: { rows: Row[]; title: string }) => {
  const theme = useTheme();

  if (rows.length === 0) {
    return null;
  }

  return (
    <View style={{ gap: 6 }}>
      <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>{title}</Eyebrow>
      <View
        style={{
          backgroundColor: theme.color.card,
          borderCurve: "continuous",
          borderRadius: theme.radius.card,
          overflow: "hidden",
        }}
      >
        {rows.map((row, index) => (
          <FindingRow
            key={row.key}
            row={row}
            last={index === rows.length - 1}
          />
        ))}
      </View>
    </View>
  );
};

const Alternatives = ({ barcode }: { barcode: string }) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const [better, setBetter] = useState<Alternative[] | null>(null);

  useEffect(() => {
    let live = true;

    // Fetched after the sheet is on screen: the verdict must not wait on a search.
    const load = async () => {
      const found = await fetchAlternatives(barcode);

      if (live) {
        setBetter(found);
      }
    };

    void load();

    return () => {
      live = false;
    };
  }, [barcode]);

  if (better === null || better.length === 0) {
    return null;
  }

  return (
    <View style={{ gap: 6 }}>
      <View
        style={{
          alignItems: "baseline",
          flexDirection: "row",
          justifyContent: "space-between",
          paddingHorizontal: theme.space.lg,
        }}
      >
        <Eyebrow>{t("logging.productVerdict.instead")}</Eyebrow>
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {t("logging.productVerdict.sameAisle")}
        </Text>
      </View>
      <View
        style={{
          backgroundColor: theme.color.card,
          borderCurve: "continuous",
          borderRadius: theme.radius.card,
          overflow: "hidden",
        }}
      >
        {better.map((candidate, index) => (
          <Tap
            key={candidate.barcode}
            onPress={() =>
              router.replace({
                params: { barcode: candidate.barcode },
                pathname: "/product",
              })
            }
            accessibilityLabel={t("logging.productVerdict.view", {
              name: candidate.name,
            })}
            style={{
              alignItems: "center",
              flexDirection: "row",
              gap: theme.space.md,
              paddingLeft: theme.space.lg,
            }}
          >
            {candidate.imageUrl === null ? (
              <View
                style={{
                  backgroundColor: theme.color.surface,
                  borderRadius: 10,
                  height: 40,
                  width: 40,
                }}
              />
            ) : (
              <Image
                source={{ uri: candidate.imageUrl }}
                resizeMode="contain"
                style={{
                  backgroundColor: "#FFFFFF",
                  borderRadius: 10,
                  height: 40,
                  width: 40,
                }}
              />
            )}
            <View
              style={{
                alignItems: "center",
                borderBottomColor: theme.color.line,
                borderBottomWidth:
                  index === better.length - 1 ? 0 : StyleSheet.hairlineWidth,
                flex: 1,
                flexDirection: "row",
                gap: theme.space.md,
                minHeight: 60,
                paddingRight: theme.space.lg,
                paddingVertical: 10,
              }}
            >
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={[theme.text.body, { color: theme.color.ink }]}>
                  {candidate.name}
                </Text>
                <Text
                  style={[
                    theme.text.caption,
                    { color: theme.color.inkSecondary },
                  ]}
                >
                  {`${candidate.brand ?? t("logging.productVerdict.noBrand")} · ${Math.round(candidate.kcalPer100)}\u00A0cal / 100\u00A0g`}
                </Text>
              </View>
              <View
                style={{
                  alignItems: "center",
                  backgroundColor:
                    candidate.nutriscoreGrade <= "b"
                      ? theme.color.positive
                      : theme.color.accent,
                  borderRadius: theme.radius.pill,
                  minWidth: 30,
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                }}
              >
                <Text
                  style={{
                    ...theme.font.rounded,
                    color: theme.color.onBand,
                    fontSize: 13,
                    lineHeight: 18,
                  }}
                >
                  {candidate.nutriscoreGrade.toUpperCase()}
                </Text>
              </View>
            </View>
          </Tap>
        ))}
      </View>
    </View>
  );
};

/**
 * What Gloups makes of a packaged product: the mark, then every reason for it,
 * faults first. A row that stands on a nutrient opens the scale it was judged
 * against, because a level nobody can check is a level nobody should trust.
 */
export const ProductVerdict = ({ product }: { product: Product }) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const rows = productRows(product);
  const against = rows.filter((row) => row.tone !== "good");
  const inFavour = rows.filter((row) => row.tone === "good");

  return (
    <View style={{ gap: 22 }}>
      {product.score === null ? (
        <View
          style={{
            backgroundColor: theme.color.card,
            borderCurve: "continuous",
            borderRadius: theme.radius.card,
            gap: 4,
            padding: theme.space.lg,
          }}
        >
          <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>
            {t("logging.productVerdict.noScoreTitle")}
          </Text>
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {t("logging.productVerdict.noScoreBody")}
          </Text>
        </View>
      ) : (
        <View style={{ gap: theme.space.sm }}>
          <View
            style={{
              alignItems: "center",
              backgroundColor: theme.color.card,
              borderCurve: "continuous",
              borderRadius: theme.radius.card,
              flexDirection: "row",
              gap: theme.space.lg,
              padding: theme.space.lg,
            }}
          >
            <ScoreRing
              score={product.score}
              size={68}
              stroke={7}
              fontSize={26}
            />
            <View style={{ flex: 1, gap: 2 }}>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                style={[
                  theme.text.heading,
                  { color: bandText(product.score.band, theme) },
                ]}
              >
                {bandLabel(product.score.band)}
              </Text>
              <Text
                style={[
                  theme.text.caption,
                  { color: theme.color.inkSecondary },
                ]}
              >
                {t("logging.productVerdict.summary", {
                  negative: t("logging.productVerdict.negative", {
                    count: against.length,
                  }),
                  positive: t("logging.productVerdict.positive", {
                    count: inFavour.length,
                  }),
                })}
              </Text>
            </View>
          </View>

          {Boolean(product.score.cappedBy) && (
            <Text
              style={[
                theme.text.caption,
                {
                  color: theme.color.inkSecondary,
                  paddingHorizontal: theme.space.lg,
                },
              ]}
            >
              {t("logging.productVerdict.capped", {
                additive: product.score.cappedBy?.toUpperCase(),
              })}
            </Text>
          )}
        </View>
      )}

      <Group rows={against} title={t("logging.productVerdict.negatives")} />
      <Group rows={inFavour} title={t("logging.productVerdict.positives")} />

      {product.ingredients !== null && (
        <View style={{ gap: 6 }}>
          <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>
            {t("logging.productVerdict.ingredients")}
          </Eyebrow>
          <View
            style={{
              backgroundColor: theme.color.card,
              borderCurve: "continuous",
              borderRadius: theme.radius.card,
              padding: theme.space.lg,
            }}
          >
            <Text
              style={[theme.text.caption, { color: theme.color.inkSecondary }]}
            >
              {product.ingredients}
            </Text>
          </View>
        </View>
      )}

      <Alternatives barcode={product.barcode} />
    </View>
  );
};
