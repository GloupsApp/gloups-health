import { isLiquidGlassAvailable } from "expo-glass-effect";
import { router } from "expo-router";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { useTranslation } from "react-i18next";
import { Platform, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Glass } from "@/components/Glass";
import { Icon } from "@/components/Icon";
import { ScanSessionBar } from "@/components/ScanSessionBar";
import { Tap } from "@/components/Tap";
import { useScanSessionStore } from "@/store/scanSession";
import { useTheme } from "@/theme/useTheme";

/** The tab bar's own accessory exists from iOS 26; before that the same controls float above the bar. */
const ACCESSORY = Platform.OS === "ios" && isLiquidGlassAvailable();
/** The classic tab bar's height above the home indicator. */
const TAB_BAR = Platform.OS === "ios" ? 49 : 80;

/** The most prominent control of the app: tinted glass, solid orange when glass is off. */
function AddMeal({ inline = false }: { inline?: boolean }) {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <Tap
      haptic
      onPress={() => router.push("/camera")}
      accessibilityLabel={t("home.tabs.addMeal")}
      style={{ flex: 1 }}
    >
      <Glass
        interactive
        tint={theme.color.primaryFill}
        style={{
          flex: 1,
          minHeight: 48,
          borderRadius: theme.radius.pill,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          paddingHorizontal: 16,
        }}
      >
        <Icon
          name="plus"
          size={17}
          weight="bold"
          color={theme.color.onPrimary}
        />
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.3}
          style={[theme.text.button, { color: theme.color.onPrimary }]}
        >
          {inline ? t("home.tabs.add") : t("home.tabs.addMeal")}
        </Text>
      </Glass>
    </Tap>
  );
}

function Accessory() {
  const inline = NativeTabs.BottomAccessory.usePlacement() === "inline";
  const scanning = useScanSessionStore((state) => state.products.length > 0);
  return scanning ? (
    <ScanSessionBar inline={inline} />
  ) : (
    <AddMeal inline={inline} />
  );
}

function FloatingAccessory() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const scanning = useScanSessionStore((state) => state.products.length > 0);

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: "absolute",
        left: theme.space.lg,
        right: theme.space.lg,
        bottom: insets.bottom + TAB_BAR + 10,
        height: 52,
        flexDirection: "row",
        borderRadius: theme.radius.pill,
        shadowColor: "#000000",
        shadowOpacity: 0.18,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 6 },
      }}
    >
      {scanning ? (
        <Glass
          style={{
            flex: 1,
            flexDirection: "row",
            borderRadius: theme.radius.pill,
          }}
        >
          <ScanSessionBar />
        </Glass>
      ) : (
        <AddMeal />
      )}
    </View>
  );
}

export default function TabsLayout() {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();

  return (
    <View style={{ flex: 1 }}>
      {/* The icons are drawn in their own duotone colours; the tint reaches only the labels. */}
      <NativeTabs
        minimizeBehavior="onScrollDown"
        tintColor={theme.color.accentText}
      >
        {ACCESSORY && (
          <NativeTabs.BottomAccessory>
            <Accessory />
          </NativeTabs.BottomAccessory>
        )}
        <NativeTabs.Trigger name="index">
          <NativeTabs.Trigger.Icon
            renderingMode="original"
            src={{
              default: require("../../assets/tabs/bowl.png"),
              selected: require("../../assets/tabs/bowl-selected.png"),
            }}
          />
          <NativeTabs.Trigger.Label>
            {t("home.tabs.today")}
          </NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="cuisine">
          <NativeTabs.Trigger.Icon
            renderingMode="original"
            src={{
              default: require("../../assets/tabs/pan.png"),
              selected: require("../../assets/tabs/pan-selected.png"),
            }}
          />
          <NativeTabs.Trigger.Label>
            {t("home.tabs.kitchen")}
          </NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="progress">
          <NativeTabs.Trigger.Icon
            renderingMode="original"
            src={{
              default: require("../../assets/tabs/curve.png"),
              selected: require("../../assets/tabs/curve-selected.png"),
            }}
          />
          <NativeTabs.Trigger.Label>
            {t("home.tabs.progress")}
          </NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="settings">
          <NativeTabs.Trigger.Icon
            renderingMode="original"
            src={{
              default: require("../../assets/tabs/sliders.png"),
              selected: require("../../assets/tabs/sliders-selected.png"),
            }}
          />
          <NativeTabs.Trigger.Label>
            {t("home.tabs.settings")}
          </NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      </NativeTabs>
      {/* No tab has a navigation bar: without this, scrolled content runs under the clock. */}
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: insets.top,
          backgroundColor: theme.color.background,
        }}
      />
      {!ACCESSORY && <FloatingAccessory />}
    </View>
  );
}
