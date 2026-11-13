import { router } from "expo-router";
import { memo, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fetchManifest, offlineState } from "@/catalog/offline";
import { Eyebrow } from "@/components/eyebrow";
import { Icon } from "@/components/icon";
import { SearchField } from "@/components/search-field";
import { Tap } from "@/components/tap";
import { bandColor, productImage } from "@/lib/product";
import { useSheetTop } from "@/lib/sheet";
import type { Product } from "@/store/product";
import { useProductSearchStore } from "@/store/product-search";
import { useTheme } from "@/theme/use-theme";

/** Long enough not to search on the first letter, short enough for "riz". */
const MIN_LENGTH = 2;

const ProductRowView = ({
  product,
  last,
}: {
  product: Product;
  last: boolean;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const image = productImage(product);

  return (
    <Tap
      onPress={() =>
        router.replace({
          params: { barcode: product.barcode },
          pathname: "/product",
        })
      }
      accessibilityLabel={t("logging.productVerdict.view", {
        name: product.name,
      })}
      style={{
        alignItems: "center",
        flexDirection: "row",
        gap: theme.space.md,
        paddingLeft: theme.space.lg,
      }}
    >
      {/* The packaging first: it is how a product is recognised on a shelf. */}
      {image === null ? (
        <View
          style={{
            alignItems: "center",
            backgroundColor: theme.color.surface,
            borderCurve: "continuous",
            borderRadius: 10,
            height: 44,
            justifyContent: "center",
            width: 44,
          }}
        >
          <Icon
            name="package"
            size={20}
            weight="light"
            color={theme.color.inkTertiary}
          />
        </View>
      ) : (
        <Image
          source={{ uri: image }}
          resizeMode="contain"
          style={{
            backgroundColor: "#FFFFFF",
            borderRadius: 10,
            height: 44,
            width: 44,
          }}
        />
      )}
      <View
        style={{
          alignItems: "center",
          borderBottomColor: theme.color.line,
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
          flex: 1,
          flexDirection: "row",
          gap: theme.space.md,
          minHeight: 64,
          paddingRight: theme.space.lg,
          paddingVertical: 10,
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
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {`${product.brand === null ? "" : `${product.brand} · `}${t("logging.products.per100", { kcal: Math.round(product.kcalPer100) })}`}
          </Text>
        </View>
        {product.score !== null && (
          <View
            style={{
              alignItems: "center",
              backgroundColor: bandColor(product.score.band, theme),
              borderRadius: theme.radius.pill,
              minWidth: 34,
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
              {product.score.value}
            </Text>
          </View>
        )}
      </View>
    </Tap>
  );
};

const ProductRow = memo(ProductRowView);

/**
 * A product by its name, for the times the barcode is unreachable: the jar is
 * at home, the packaging is gone, or the code will not read.
 */
const ProductsScreen = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const sheetTop = useSheetTop();
  const products = useProductSearchStore((state) => state.products);
  const status = useProductSearchStore((state) => state.status);
  const search = useProductSearchStore((state) => state.search);
  const reset = useProductSearchStore((state) => state.reset);
  const [text, setText] = useState("");
  const [stale, setStale] = useState(false);

  // A catalogue downloaded before today has no pictures in it, and answers
  // before the server does: better to say so than to show grey squares.
  useEffect(() => {
    const check = async () => {
      const local = await offlineState();

      if (local.country === null) {
        return;
      }

      const manifest = await fetchManifest(local.country);
      setStale(manifest !== null && local.version !== manifest.version);
    };

    void check();
  }, []);

  useEffect(() => {
    if (text.length < MIN_LENGTH) {
      reset();
    } else {
      void search(text);
    }
  }, [text, search, reset]);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{ backgroundColor: theme.color.background, flex: 1 }}
    >
      <View
        style={{
          gap: theme.space.sm,
          paddingHorizontal: theme.space.screen,
          paddingTop: sheetTop + theme.space.sm,
        }}
      >
        <Text
          accessibilityRole="header"
          style={[theme.text.title, { color: theme.color.ink }]}
        >
          {t("logging.products.title")}
        </Text>
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: theme.space.md,
          }}
        >
          <View style={{ flex: 1 }}>
            <SearchField
              placeholder={t("logging.products.searchPlaceholder")}
              onSearch={setText}
              autoFocus
            />
          </View>
          <Tap
            onPress={() => router.back()}
            accessibilityLabel={t("common.close")}
            style={{ justifyContent: "center", minHeight: 44 }}
          >
            <Text style={[theme.text.body, { color: theme.color.accentText }]}>
              {t("common.cancel")}
            </Text>
          </Tap>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{
          gap: 6,
          paddingBottom: insets.bottom + 20,
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.lg,
        }}
        keyboardShouldPersistTaps="handled"
      >
        {stale && (
          <Tap
            onPress={() => router.replace("/settings/offline")}
            accessibilityLabel={t("logging.products.staleLabel")}
            style={{
              alignItems: "center",
              backgroundColor: theme.color.card,
              borderCurve: "continuous",
              borderRadius: theme.radius.card,
              flexDirection: "row",
              gap: theme.space.md,
              marginBottom: theme.space.lg,
              padding: theme.space.md,
              paddingLeft: theme.space.lg,
            }}
          >
            <View
              style={{
                alignItems: "center",
                backgroundColor: theme.color.accent,
                borderRadius: 8,
                height: 30,
                justifyContent: "center",
                width: 30,
              }}
            >
              <Icon name="package" size={17} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={[theme.text.label, { color: theme.color.ink }]}>
                {t("logging.products.staleTitle")}
              </Text>
              <Text
                style={[
                  theme.text.caption,
                  { color: theme.color.inkSecondary },
                ]}
              >
                {t("logging.products.staleBody")}
              </Text>
            </View>
            <Icon
              name="chevron"
              size={13}
              weight="bold"
              color={theme.color.inkTertiary}
            />
          </Tap>
        )}

        {status === "loading" && (
          <ActivityIndicator
            color={theme.color.accent}
            style={{ marginTop: 20 }}
          />
        )}

        {status === "empty" && (
          <Text
            style={[
              theme.text.body,
              {
                color: theme.color.inkSecondary,
                paddingHorizontal: theme.space.lg,
              },
            ]}
          >
            {t("logging.products.empty")}
          </Text>
        )}

        {status === "error" && (
          <Text
            style={[
              theme.text.body,
              {
                color: theme.color.inkSecondary,
                paddingHorizontal: theme.space.lg,
              },
            ]}
          >
            {t("logging.products.error")}
          </Text>
        )}

        {products.length > 0 && (
          <>
            <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>
              {t("logging.products.results", { count: products.length })}
            </Eyebrow>
            <View
              style={{
                backgroundColor: theme.color.card,
                borderCurve: "continuous",
                borderRadius: theme.radius.card,
                overflow: "hidden",
              }}
            >
              {products.map((product, index) => (
                <ProductRow
                  key={product.barcode}
                  product={product}
                  last={index === products.length - 1}
                />
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export default ProductsScreen;
