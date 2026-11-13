import { router } from "expo-router";
import { memo, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/Button";
import { Eyebrow } from "@/components/Eyebrow";
import { ScoreRing } from "@/components/ProductVerdict";
import { Tap } from "@/components/Tap";
import { bandColor, bandLabel } from "@/lib/product";
import { useSheetTop } from "@/lib/sheet";
import {
  byScore,
  useScanSessionStore,
  type ScannedProduct,
} from "@/store/scanSession";
import { useTheme } from "@/theme/useTheme";

const RankRow = memo(function RankRow({
  product,
  rank,
  last,
}: {
  product: ScannedProduct;
  rank: number;
  last: boolean;
}) {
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
});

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
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <View
        style={{
          paddingTop: sheetTop + theme.space.xs,
          paddingHorizontal: theme.space.screen + theme.space.xs,
          flexDirection: "row",
          alignItems: "flex-end",
          justifyContent: "space-between",
          gap: theme.space.md,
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
            minHeight: 44,
            justifyContent: "center",
            marginBottom: theme.space.xs,
          }}
        >
          <Text style={[theme.text.body, { color: theme.color.accentText }]}>
            {t("logging.session.clear")}
          </Text>
        </Tap>
      </View>

      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.lg,
          paddingBottom: theme.space.lg,
          gap: 6,
        }}
      >
        {best !== undefined && best.score !== null && (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: theme.space.md,
              backgroundColor: theme.color.card,
              borderRadius: theme.radius.card,
              borderCurve: "continuous",
              padding: theme.space.lg,
              marginBottom: theme.space.lg,
            }}
          >
            <ScoreRing score={best.score} size={56} stroke={7} fontSize={18} />
            <Text
              style={[
                theme.text.caption,
                { flex: 1, color: theme.color.inkSecondary },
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
                borderRadius: theme.radius.card,
                borderCurve: "continuous",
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
          paddingHorizontal: theme.space.screen,
          paddingBottom: insets.bottom + 14,
          flexDirection: "row",
          gap: theme.space.sm,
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
