import { router } from "expo-router";
import { memo, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { Eyebrow } from "@/components/eyebrow";
import { ScoreRing } from "@/components/product-verdict";
import { Tap } from "@/components/tap";
import { bandColor, bandLabel } from "@/lib/product";
import { useSheetTop } from "@/lib/sheet";
import { byScore, useScanSessionStore } from "@/store/scan-session";
import type { ScannedProduct } from "@/store/scan-session";
import { useTheme } from "@/theme/use-theme";

const RankRow = memo(
  ({
    product,
    rank,
    last,
  }: {
    product: ScannedProduct;
    rank: number;
    last: boolean;
  }) => {
    const theme = useTheme();
    const { t } = useTranslation();

    return (
      <Tap
        onPress={() =>
          router.push({
            pathname: "/product",
            params: { barcode: product.barcode },
          })
        }
        accessibilityLabel={t("logging.productVerdict.view", {
          name: product.name,
        })}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: theme.space.md,
          paddingLeft: theme.space.lg,
        }}
      >
        <Text
          style={[
            theme.text.meta,
            { minWidth: 16, color: theme.color.inkSecondary },
          ]}
        >
          {rank}
        </Text>
        <View
          style={{
            flex: 1,
            minHeight: 56,
            flexDirection: "row",
            alignItems: "center",
            gap: theme.space.md,
            paddingVertical: theme.space.sm,
            paddingRight: theme.space.lg,
            borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
            borderBottomColor: theme.color.line,
          }}
        >
          <View style={{ flex: 1, gap: 1 }}>
            <Text
              numberOfLines={2}
              style={[theme.text.body, { color: theme.color.ink }]}
            >
              {product.name}
            </Text>
            <Text
              numberOfLines={1}
              style={[theme.text.caption, { color: theme.color.inkSecondary }]}
            >
              {`${product.brand ?? t("logging.productVerdict.noBrand")} · ${Math.round(product.kcalPer100)}\u00a0cal / 100\u00a0g`}
            </Text>
          </View>
          <View
            style={{
              minWidth: 34,
              borderRadius: theme.radius.pill,
              paddingHorizontal: 8,
              paddingVertical: 3,
              alignItems: "center",
              backgroundColor:
                product.score === null
                  ? theme.color.surface
                  : bandColor(product.score.band, theme),
            }}
          >
            <Text
              style={{
                ...theme.font.rounded,
                fontSize: 13,
                lineHeight: 18,
                color:
                  product.score === null
                    ? theme.color.inkSecondary
                    : theme.color.onBand,
              }}
            >
              {product.score?.value ?? "?"}
            </Text>
          </View>
        </View>
      </Tap>
    );
  }
);

/**
 * The products of a scanning session, best first. This is where two jars off
 * the same shelf get settled.
 */
export default function SessionScreen() {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const sheetTop = useSheetTop();
  const products = useScanSessionStore((state) => state.products);
  const clear = useScanSessionStore((state) => state.clear);
  const sorted = useMemo(() => byScore(products), [products]);
  const best = sorted[0];

  return (
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <View
        style={{
          alignItems: "flex-end",
          flexDirection: "row",
          gap: theme.space.md,
          justifyContent: "space-between",
          paddingHorizontal: theme.space.screen + theme.space.xs,
          paddingTop: sheetTop + theme.space.xs,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {t("logging.session.inProgress")}
          </Text>
          <Text
            accessibilityRole="header"
            style={[theme.text.title, { color: theme.color.ink }]}
          >
            {products.length === 1
              ? t("logging.session.oneProduct")
              : t("logging.session.products", { count: products.length })}
          </Text>
        </View>
        <Tap
          accessibilityLabel={t("logging.session.clearLabel")}
          onPress={() => {
            clear();
            router.back();
          }}
          style={{
            justifyContent: "center",
            marginBottom: theme.space.xs,
            minHeight: 44,
          }}
        >
          <Text style={[theme.text.body, { color: theme.color.accentText }]}>
            {t("logging.session.clear")}
          </Text>
        </Tap>
      </View>

      <ScrollView
        contentContainerStyle={{
          gap: 6,
          paddingBottom: theme.space.lg,
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.lg,
        }}
      >
        {best !== undefined && best.score !== null && (
          <View
            style={{
              alignItems: "center",
              backgroundColor: theme.color.card,
              borderCurve: "continuous",
              borderRadius: theme.radius.card,
              flexDirection: "row",
              gap: theme.space.md,
              marginBottom: theme.space.lg,
              padding: theme.space.lg,
            }}
          >
            <ScoreRing score={best.score} size={56} stroke={7} fontSize={18} />
            <Text
              style={[
                theme.text.caption,
                { color: theme.color.inkSecondary, flex: 1 },
              ]}
            >
              {t("logging.session.bestBefore")}
              <Text style={{ ...theme.font.bodyHeavy, color: theme.color.ink }}>
                {best.name}
              </Text>
              {t("logging.session.bestAfter", {
                band: bandLabel(best.score.band).toLowerCase(),
                value: best.score.value,
              })}
            </Text>
          </View>
        )}

        {sorted.length > 0 && (
          <>
            <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>
              {t("logging.session.ranking")}
            </Eyebrow>
            <View
              style={{
                backgroundColor: theme.color.card,
                borderCurve: "continuous",
                borderRadius: theme.radius.card,
                overflow: "hidden",
              }}
            >
              {sorted.map((product, index) => (
                <RankRow
                  key={product.barcode}
                  product={product}
                  rank={index + 1}
                  last={index === sorted.length - 1}
                />
              ))}
            </View>
          </>
        )}
      </ScrollView>

      <View
        style={{
          flexDirection: "row",
          gap: theme.space.sm,
          paddingBottom: insets.bottom + 14,
          paddingHorizontal: theme.space.screen,
        }}
      >
        <Button
          label={t("logging.session.scanMore")}
          onPress={() => {
            router.back();
            router.navigate("/scanner");
          }}
          style={{ flex: 1 }}
        />
        <Button
          label={t("common.close")}
          variant="secondary"
          onPress={() => router.back()}
        />
      </View>
    </View>
  );
}
