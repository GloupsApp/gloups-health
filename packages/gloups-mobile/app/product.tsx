import { router, useLocalSearchParams } from "expo-router";
import { Fragment, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Animated from "react-native-reanimated";
import { useShallow } from "zustand/react/shallow";

import { BottomBar } from "@/components/BottomBar";
import { Button } from "@/components/Button";
import { Eyebrow } from "@/components/Eyebrow";
import { Icon } from "@/components/Icon";
import { ProductVerdict } from "@/components/ProductVerdict";
import { Rise } from "@/components/Rise";
import { SheetHeader } from "@/components/SheetHeader";
import { Tap } from "@/components/Tap";
import { formatDecimal } from "@/i18n/format";
import { formatKcal } from "@/lib/format";
import { announceLogged } from "@/lib/logged";
import { productImage } from "@/lib/product";
import { useProductStore, scaleToGrams } from "@/store/product";
import { arrive, STAGGER_MS } from "@/theme/motion";
import { useTheme } from "@/theme/useTheme";

const STEP_G = 10;

export default function ProductScreen() {
  const theme = useTheme();
  const { t } = useTranslation();
  // French writes 1,5 g where English writes 1.5 g.
  const { barcode } = useLocalSearchParams<{ barcode: string }>();
  const { status, product, grams, saveError, lookup, setGrams, log, reset } =
    useProductStore(
      useShallow((state) => ({
        status: state.status,
        product: state.product,
        grams: state.grams,
        saveError: state.saveError,
        lookup: state.lookup,
        setGrams: state.setGrams,
        log: state.log,
        reset: state.reset,
      }))
    );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (barcode) void lookup(barcode);
  }, [barcode, lookup]);

  const close = () => {
    reset();
    router.back();
  };

  const confirm = async () => {
    setSaving(true);
    await log();
    setSaving(false);

    // A failed save keeps the product on screen with saveError, to try again.
    const { status: after, meal, queued } = useProductStore.getState();
    if (after !== "logged") return;

    reset();
    router.dismissAll();
    if (queued) announceLogged({ status: "queued" });
    else if (meal !== null) announceLogged({ status: "logged", meal });
  };

  if (status === "loading" || status === "idle") {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.color.background,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <ActivityIndicator color={theme.color.accent} />
      </View>
    );
  }

  if (status === "unknown" || status === "error" || !product) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.color.background }}>
        <SheetHeader onClose={close} />
        <View
          style={{
            paddingHorizontal: theme.space.screen,
            paddingTop: theme.space.lg,
            gap: theme.space.md,
          }}
        >
          <Text
            accessibilityRole="header"
            style={[theme.text.title, { color: theme.color.ink }]}
          >
            {status === "unknown"
              ? t("logging.productScreen.unknownTitle")
              : t("logging.productScreen.errorTitle")}
          </Text>
          <Text
            style={[
              theme.text.body,
              { color: theme.color.inkSecondary, marginBottom: theme.space.sm },
            ]}
          >
            {status === "unknown"
              ? t("logging.productScreen.unknownBody")
              : t("logging.productScreen.errorBody")}
          </Text>
          {status === "error" && barcode && (
            <Button
              label={t("common.retry")}
              onPress={() => void lookup(barcode)}
            />
          )}
          <Button
            label={t("logging.productScreen.describe")}
            variant={status === "error" ? "secondary" : "primary"}
            onPress={() => router.replace("/log")}
          />
        </View>
      </View>
    );
  }

  const kcal = scaleToGrams(product.kcalPer100, grams);
  const macros: [string, number, string, string][] = [
    [
      t("logging.productScreen.protein"),
      scaleToGrams(product.proteinPer100, grams),
      theme.color.protein,
      theme.color.proteinText,
    ],
    [
      t("logging.productScreen.carbs"),
      scaleToGrams(product.carbPer100, grams),
      theme.color.carb,
      theme.color.carbText,
    ],
    [
      t("logging.productScreen.fat"),
      scaleToGrams(product.fatPer100, grams),
      theme.color.fat,
      theme.color.fatText,
    ],
  ];
  const image = productImage(product);

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <SheetHeader
        onClose={close}
        right={
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              backgroundColor: theme.color.positiveSoft,
              borderRadius: theme.radius.pill,
              paddingHorizontal: 12,
              paddingVertical: 6,
            }}
          >
            <Icon
              name="check"
              size={13}
              weight="bold"
              color={theme.color.positiveText}
            />
            <Text
              style={[theme.text.meta, { color: theme.color.positiveText }]}
            >
              {t("logging.productScreen.exact")}
            </Text>
          </View>
        }
      />

      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.md,
          paddingBottom: 24,
          gap: 22,
        }}
      >
        <Animated.View
          entering={arrive(0)}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: theme.space.lg,
          }}
        >
          {image === null ? (
            <View
              style={{
                width: 88,
                height: 88,
                borderRadius: 20,
                borderCurve: "continuous",
                backgroundColor: theme.color.card,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon
                name="package"
                size={34}
                weight="light"
                color={theme.color.inkTertiary}
              />
            </View>
          ) : (
            <Tap
              onPress={() =>
                router.push({
                  pathname: "/photo/[id]",
                  params: { id: product.barcode, kind: "product" },
                })
              }
              accessibilityLabel={t("logging.productScreen.enlarge")}
            >
              <Image
                // The catalogue carries the thumbnail; the sheet shows it at 88
                // points, where the larger cut of the same shot is not blurred.
                source={{ uri: image }}
                resizeMode="contain"
                style={{
                  width: 88,
                  height: 88,
                  borderRadius: 20,
                  backgroundColor: "#FFFFFF",
                }}
              />
            </Tap>
          )}
          <View style={{ flex: 1, gap: 2 }}>
            <Text
              accessibilityRole="header"
              style={[theme.text.heading, { color: theme.color.ink }]}
            >
              {product.name}
            </Text>
            {product.brand !== null && (
              <Text
                style={[
                  theme.text.caption,
                  { color: theme.color.inkSecondary },
                ]}
              >
                {product.brand}
              </Text>
            )}
          </View>
        </Animated.View>

        <Rise index={1}>
          <ProductVerdict product={product} />
        </Rise>

        <Animated.View entering={arrive(2 * STAGGER_MS)} style={{ gap: 6 }}>
          <View
            style={{
              backgroundColor: theme.color.card,
              borderRadius: theme.radius.card,
              borderCurve: "continuous",
              padding: theme.space.lg,
              gap: theme.space.md,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: theme.space.md,
              }}
            >
              <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>
                {t("logging.productScreen.howMuch")}
              </Text>
              {/* The iOS stepper: one capsule, the figure between its two halves. */}
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  backgroundColor: theme.color.surface,
                  borderRadius: 10,
                  borderCurve: "continuous",
                }}
              >
                <Tap
                  onPress={() => setGrams(grams - STEP_G)}
                  accessibilityLabel={t("logging.quantityEditor.less")}
                  hitSlop={{ top: 4, bottom: 4 }}
                  style={{
                    width: 46,
                    height: 36,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Icon
                    name="minus"
                    size={16}
                    weight="bold"
                    color={theme.color.ink}
                  />
                </Tap>
                <Text
                  accessibilityLiveRegion="polite"
                  style={{
                    minWidth: 72,
                    paddingHorizontal: theme.space.sm,
                    textAlign: "center",
                    ...theme.font.rounded,
                    fontSize: 17,
                    lineHeight: 36,
                    color: theme.color.ink,
                    borderLeftWidth: StyleSheet.hairlineWidth,
                    borderRightWidth: StyleSheet.hairlineWidth,
                    borderColor: theme.color.line,
                  }}
                >
                  {`${grams}\u00a0g`}
                </Text>
                <Tap
                  onPress={() => setGrams(grams + STEP_G)}
                  accessibilityLabel={t("logging.quantityEditor.more")}
                  hitSlop={{ top: 4, bottom: 4 }}
                  style={{
                    width: 46,
                    height: 36,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Icon
                    name="plus"
                    size={16}
                    weight="bold"
                    color={theme.color.ink}
                  />
                </Tap>
              </View>
            </View>

            {product.portions.length > 0 && (
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: theme.space.sm,
                }}
              >
                {product.portions.map((portion) => {
                  const active = portion.grams === grams;
                  return (
                    <Tap
                      key={portion.grams}
                      onPress={() => setGrams(portion.grams)}
                      accessibilityState={{ selected: active }}
                      hitSlop={{ top: 5, bottom: 5 }}
                      style={{
                        minHeight: 34,
                        paddingHorizontal: 14,
                        borderRadius: theme.radius.pill,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: active
                          ? theme.color.ink
                          : theme.color.surface,
                      }}
                    >
                      <Text
                        style={[
                          theme.text.meta,
                          {
                            color: active
                              ? theme.color.card
                              : theme.color.inkOnSurface,
                          },
                        ]}
                      >
                        {portion.label}
                      </Text>
                    </Tap>
                  );
                })}
              </View>
            )}
          </View>

          {product.allergens.length > 0 && (
            <Text
              style={[
                theme.text.caption,
                {
                  paddingHorizontal: theme.space.lg,
                  color: theme.color.inkSecondary,
                },
              ]}
            >
              {t("logging.productScreen.allergens", {
                allergens: product.allergens.join(", "),
              })}
            </Text>
          )}
        </Animated.View>

        <Animated.View entering={arrive(3 * STAGGER_MS)} style={{ gap: 6 }}>
          <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>
            {t("logging.productScreen.forGrams", { grams })}
          </Eyebrow>
          <View
            style={{
              backgroundColor: theme.color.card,
              borderRadius: theme.radius.card,
              borderCurve: "continuous",
              paddingLeft: theme.space.lg,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "baseline",
                justifyContent: "space-between",
                paddingVertical: theme.space.md,
                paddingRight: theme.space.lg,
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: theme.color.line,
              }}
            >
              <Text style={[theme.text.body, { color: theme.color.ink }]}>
                {t("logging.addFoodSheet.fields.calories")}
              </Text>
              <View
                style={{
                  flexShrink: 1,
                  flexDirection: "row",
                  alignItems: "baseline",
                  gap: 4,
                }}
              >
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                  style={[
                    theme.text.figureLarge,
                    { flexShrink: 1, color: theme.color.ink },
                  ]}
                >
                  {formatKcal(kcal)}
                </Text>
                <Text
                  style={[theme.text.meta, { color: theme.color.inkSecondary }]}
                >
                  cal
                </Text>
              </View>
            </View>
            {macros.map(([label, value, colour, ink], index) => (
              <View
                key={label}
                style={{
                  minHeight: 44,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  paddingRight: theme.space.lg,
                  borderBottomWidth:
                    index === macros.length - 1 ? 0 : StyleSheet.hairlineWidth,
                  borderBottomColor: theme.color.line,
                }}
              >
                <View
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: colour,
                  }}
                />
                <Text
                  style={[theme.text.body, { flex: 1, color: theme.color.ink }]}
                >
                  {label}
                </Text>
                <Text
                  style={[theme.text.bodyStrong, { color: ink }]}
                >{`${formatDecimal(value)}\u00a0g`}</Text>
              </View>
            ))}
          </View>
        </Animated.View>
      </ScrollView>

      {/* The total and the button stay in reach while the sheet scrolls. */}
      <BottomBar style={{ flexDirection: "row", alignItems: "center" }}>
        {saveError ? (
          <Text
            accessibilityRole="alert"
            numberOfLines={2}
            style={[theme.text.caption, { flex: 1, color: theme.color.danger }]}
          >
            {t("logging.productScreen.saveError")}
          </Text>
        ) : (
          <View style={{ flex: 1 }}>
            <Text
              numberOfLines={1}
              style={[theme.text.meta, { color: theme.color.ink }]}
            >
              {`${t("logging.productScreen.forGrams", { grams })} · ${formatKcal(kcal)}\u00a0cal`}
            </Text>
            <Text
              numberOfLines={1}
              style={[theme.text.caption, { color: theme.color.inkSecondary }]}
            >
              {macros.map(([label, value, , ink], index) => (
                <Fragment key={label}>
                  {index > 0 && " · "}
                  <Text
                    style={{ color: ink }}
                  >{`${label.charAt(0)} ${formatDecimal(value)}`}</Text>
                </Fragment>
              ))}
            </Text>
          </View>
        )}
        <Button
          label={saveError ? t("common.retry") : t("logging.addFoodSheet.add")}
          loading={saving}
          onPress={() => void confirm()}
        />
      </BottomBar>
    </View>
  );
}
