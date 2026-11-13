import { isLiquidGlassAvailable } from "expo-glass-effect";
import { router } from "expo-router";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { useTranslation } from "react-i18next";
import { Platform, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Glass } from "@/components/glass";
import { Icon } from "@/components/icon";
import { ScanSessionBar } from "@/components/scan-session-bar";
import { Tap } from "@/components/tap";
import { useScanSessionStore } from "@/store/scan-session";
import { useTheme } from "@/theme/use-theme";

import bowlSelectedIcon from "../../assets/tabs/bowl-selected.png";
import bowlIcon from "../../assets/tabs/bowl.png";
import curveSelectedIcon from "../../assets/tabs/curve-selected.png";
import curveIcon from "../../assets/tabs/curve.png";
import panSelectedIcon from "../../assets/tabs/pan-selected.png";
import panIcon from "../../assets/tabs/pan.png";
import slidersSelectedIcon from "../../assets/tabs/sliders-selected.png";
import slidersIcon from "../../assets/tabs/sliders.png";

/** The tab bar's own accessory exists from iOS 26; before that the same controls float above the bar. */
const ACCESSORY = Platform.OS === "ios" && isLiquidGlassAvailable();

/** The classic tab bar's height above the home indicator. */
const TAB_BAR = Platform.OS === "ios" ? 49 : 80;

/** The most prominent control of the app: tinted glass, solid orange when glass is off. */
const AddMeal = ({ inline = false }: { inline?: boolean }) => {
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
          alignItems: "center",
          borderRadius: theme.radius.pill,
          flex: 1,
          flexDirection: "row",
          gap: 8,
          justifyContent: "center",
          minHeight: 48,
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
};

const Accessory = () => {
  const inline = NativeTabs.BottomAccessory.usePlacement() === "inline";
  const scanning = useScanSessionStore((state) => state.products.length > 0);

  return scanning ? (
    <ScanSessionBar inline={inline} />
  ) : (
    <AddMeal inline={inline} />
  );
};

const FloatingAccessory = () => {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const scanning = useScanSessionStore((state) => state.products.length > 0);

  return (
    <View
      pointerEvents="box-none"
      style={{
        borderRadius: theme.radius.pill,
        bottom: insets.bottom + TAB_BAR + 10,
        flexDirection: "row",
        height: 52,
        left: theme.space.lg,
        position: "absolute",
        right: theme.space.lg,
        shadowColor: "#000000",
        shadowOffset: { height: 6, width: 0 },
        shadowOpacity: 0.18,
        shadowRadius: 14,
      }}
    >
      {scanning ? (
        <Glass
          style={{
            borderRadius: theme.radius.pill,
            flex: 1,
            flexDirection: "row",
          }}
        >
          <ScanSessionBar />
        </Glass>
      ) : (
        <AddMeal />
      )}
    </View>
  );
};

const TabsLayout = () => {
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
              default: bowlIcon,
              selected: bowlSelectedIcon,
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
              default: panIcon,
              selected: panSelectedIcon,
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
              default: curveIcon,
              selected: curveSelectedIcon,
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
              default: slidersIcon,
              selected: slidersSelectedIcon,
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
          backgroundColor: theme.color.background,
          height: insets.top,
          left: 0,
          position: "absolute",
          right: 0,
          top: 0,
        }}
      />
      {!ACCESSORY && <FloatingAccessory />}
    </View>
  );
};

export default TabsLayout;
