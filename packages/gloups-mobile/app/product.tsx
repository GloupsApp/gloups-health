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

import { BottomBar } from "@/components/bottom-bar";
import { Button } from "@/components/button";
import { Eyebrow } from "@/components/eyebrow";
import { Icon } from "@/components/icon";
import { ProductVerdict } from "@/components/product-verdict";
import { Rise } from "@/components/rise";
import { SheetHeader } from "@/components/sheet-header";
import { Tap } from "@/components/tap";
import { formatDecimal } from "@/i18n/format";
import { formatKcal } from "@/lib/format";
import { announceLogged } from "@/lib/logged";
import { productImage } from "@/lib/product";
import { useProductStore, scaleToGrams } from "@/store/product";
import { arrive, STAGGER_MS } from "@/theme/motion";
import { useTheme } from "@/theme/use-theme";

const STEP_G = 10;

const ProductScreen = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  // French writes 1,5 g where English writes 1.5 g.
  const { barcode } = useLocalSearchParams<{ barcode: string }>();

  const { status, product, grams, saveError, lookup, setGrams, log, reset } =
    useProductStore(
      useShallow((state) => ({
        grams: state.grams,
        log: state.log,
        lookup: state.lookup,
        product: state.product,
        reset: state.reset,
        saveError: state.saveError,
        setGrams: state.setGrams,
        status: state.status,
      }))
    );

  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (barcode) {
      void lookup(barcode);
    }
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

    if (after !== "logged") {
      return;
    }

    reset();
    router.dismissAll();

    if (queued) {
      announceLogged({ status: "queued" });
    } else if (meal !== null) {
      announceLogged({ meal, status: "logged" });
    }
  };

  if (status === "loading" || status === "idle") {
    return (
      <View
        style={{
          alignItems: "center",
          backgroundColor: theme.color.background,
          flex: 1,
          justifyContent: "center",
        }}
      >
        <ActivityIndicator color={theme.color.accent} />
      </View>
    );
  }

  if (status === "unknown" || status === "error" || !product) {
    return (
      <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
        <SheetHeader onClose={close} />
        <View
          style={{
            gap: theme.space.md,
            paddingHorizontal: theme.space.screen,
            paddingTop: theme.space.lg,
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
              onPress={() => {
                void lookup(barcode);
              }}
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
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <SheetHeader
        onClose={close}
        right={
          <View
            style={{
              alignItems: "center",
              backgroundColor: theme.color.positiveSoft,
              borderRadius: theme.radius.pill,
              flexDirection: "row",
              gap: 6,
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
          gap: 22,
          paddingBottom: 24,
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.md,
        }}
      >
        <Animated.View
          entering={arrive(0)}
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: theme.space.lg,
          }}
        >
          {image === null ? (
            <View
              style={{
                alignItems: "center",
                backgroundColor: theme.color.card,
                borderCurve: "continuous",
                borderRadius: 20,
                height: 88,
                justifyContent: "center",
                width: 88,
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
                  params: { id: product.barcode, kind: "product" },
                  pathname: "/photo/[id]",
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
                  backgroundColor: "#FFFFFF",
                  borderRadius: 20,
                  height: 88,
                  width: 88,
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
              borderCurve: "continuous",
              borderRadius: theme.radius.card,
              gap: theme.space.md,
              padding: theme.space.lg,
            }}
          >
            <View
              style={{
                alignItems: "center",
                flexDirection: "row",
                gap: theme.space.md,
                justifyContent: "space-between",
              }}
            >
              <Text style={[theme.text.bodyStrong, { color: theme.color.ink }]}>
                {t("logging.productScreen.howMuch")}
              </Text>
              {/* The iOS stepper: one capsule, the figure between its two halves. */}
              <View
                style={{
                  alignItems: "center",
                  backgroundColor: theme.color.surface,
                  borderCurve: "continuous",
                  borderRadius: 10,
                  flexDirection: "row",
                }}
              >
                <Tap
                  onPress={() => setGrams(grams - STEP_G)}
                  accessibilityLabel={t("logging.quantityEditor.less")}
                  hitSlop={{ bottom: 4, top: 4 }}
                  style={{
                    alignItems: "center",
                    height: 36,
                    justifyContent: "center",
                    width: 46,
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
                    borderColor: theme.color.line,
                    borderLeftWidth: StyleSheet.hairlineWidth,
                    borderRightWidth: StyleSheet.hairlineWidth,
                    color: theme.color.ink,
                    fontSize: 17,
                    lineHeight: 36,
                  }}
                >
                  {`${grams}\u00A0g`}
                </Text>
                <Tap
                  onPress={() => setGrams(grams + STEP_G)}
                  accessibilityLabel={t("logging.quantityEditor.more")}
                  hitSlop={{ bottom: 4, top: 4 }}
                  style={{
                    alignItems: "center",
                    height: 36,
                    justifyContent: "center",
                    width: 46,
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
                      hitSlop={{ bottom: 5, top: 5 }}
                      style={{
                        alignItems: "center",
                        backgroundColor: active
                          ? theme.color.ink
                          : theme.color.surface,
                        borderRadius: theme.radius.pill,
                        justifyContent: "center",
                        minHeight: 34,
                        paddingHorizontal: 14,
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
                  color: theme.color.inkSecondary,
                  paddingHorizontal: theme.space.lg,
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
              borderCurve: "continuous",
              borderRadius: theme.radius.card,
              paddingLeft: theme.space.lg,
            }}
          >
            <View
              style={{
                alignItems: "baseline",
                borderBottomColor: theme.color.line,
                borderBottomWidth: StyleSheet.hairlineWidth,
                flexDirection: "row",
                justifyContent: "space-between",
                paddingRight: theme.space.lg,
                paddingVertical: theme.space.md,
              }}
            >
              <Text style={[theme.text.body, { color: theme.color.ink }]}>
                {t("logging.addFoodSheet.fields.calories")}
              </Text>
              <View
                style={{
                  alignItems: "baseline",
                  flexDirection: "row",
                  flexShrink: 1,
                  gap: 4,
                }}
              >
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                  style={[
                    theme.text.figureLarge,
                    { color: theme.color.ink, flexShrink: 1 },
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
                  alignItems: "center",
                  borderBottomColor: theme.color.line,
                  borderBottomWidth:
                    index === macros.length - 1 ? 0 : StyleSheet.hairlineWidth,
                  flexDirection: "row",
                  gap: 10,
                  minHeight: 44,
                  paddingRight: theme.space.lg,
                }}
              >
                <View
                  style={{
                    backgroundColor: colour,
                    borderRadius: 4,
                    height: 8,
                    width: 8,
                  }}
                />
                <Text
                  style={[theme.text.body, { color: theme.color.ink, flex: 1 }]}
                >
                  {label}
                </Text>
                <Text
                  style={[theme.text.bodyStrong, { color: ink }]}
                >{`${formatDecimal(value)}\u00A0g`}</Text>
              </View>
            ))}
          </View>
        </Animated.View>
      </ScrollView>

      {/* The total and the button stay in reach while the sheet scrolls. */}
      <BottomBar style={{ alignItems: "center", flexDirection: "row" }}>
        {saveError ? (
          <Text
            accessibilityRole="alert"
            numberOfLines={2}
            style={[theme.text.caption, { color: theme.color.danger, flex: 1 }]}
          >
            {t("logging.productScreen.saveError")}
          </Text>
        ) : (
          <View style={{ flex: 1 }}>
            <Text
              numberOfLines={1}
              style={[theme.text.meta, { color: theme.color.ink }]}
            >
              {`${t("logging.productScreen.forGrams", { grams })} · ${formatKcal(kcal)}\u00A0cal`}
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
          onPress={() => {
            void confirm();
          }}
        />
      </BottomBar>
    </View>
  );
};

export default ProductScreen;
