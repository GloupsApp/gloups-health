import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Icon } from "@/components/icon";
import { Tap } from "@/components/tap";
import { bandColor } from "@/lib/product";
import { useScanSessionStore } from "@/store/scan-session";
import { useTheme } from "@/theme/use-theme";

/**
 * A scanning session in progress, in the tab bar's accessory the way a music
 * app keeps its player there: it follows you across the app without taking a
 * tab, and clears in one tap. The container draws the background.
 */
export const ScanSessionBar = ({ inline = false }: { inline?: boolean }) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const products = useScanSessionStore((state) => state.products);
  const clear = useScanSessionStore((state) => state.clear);
  const count = t("logging.scanSessionBar.count", { count: products.length });

  return (
    <Tap
      onPress={() => router.push("/session")}
      accessibilityLabel={t("logging.scanSessionBar.compareLabel", {
        count: products.length,
      })}
      style={{
        alignItems: "center",
        flex: 1,
        flexDirection: "row",
        gap: 10,
        minHeight: 48,
        paddingLeft: 14,
        paddingRight: 2,
      }}
    >
      <View style={{ flexDirection: "row" }}>
        {products.slice(0, 3).map((product, index) => (
          <View
            key={product.barcode}
            style={{
              backgroundColor:
                product.score === null
                  ? theme.color.inkTertiary
                  : bandColor(product.score.band, theme),
              borderColor: theme.color.card,
              borderRadius: 7,
              borderWidth: 2,
              height: 24,
              marginLeft: index === 0 ? 0 : -8,
              width: 24,
            }}
          />
        ))}
      </View>
      <View style={{ flex: 1 }}>
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.3}
          style={[theme.text.label, { color: theme.color.ink }]}
        >
          {count}
        </Text>
        {!inline && (
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.3}
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {t("logging.scanSessionBar.hint")}
          </Text>
        )}
      </View>
      <Tap
        onPress={clear}
        accessibilityLabel={t("logging.scanSessionBar.end")}
        style={{
          alignItems: "center",
          height: 44,
          justifyContent: "center",
          width: 44,
        }}
      >
        <Icon
          name="close"
          size={15}
          weight="bold"
          color={theme.color.inkSecondary}
        />
      </Tap>
    </Tap>
  );
};
