import { GloupsScreenHeader, gloupsColors, gloupsThemes } from "@gloups/ui";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import type { ComponentProps, PropsWithChildren } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  useColorScheme,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CompanionIcon } from "./companion-icon";

const styles = StyleSheet.create({
  content: { gap: 20 },
  iconButton: {
    alignItems: "center",
    borderRadius: 24,
    height: 48,
    justifyContent: "center",
    width: 48,
  },
  root: { flex: 1 },
});

export const CompanionHeaderAction = ({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: ComponentProps<typeof CompanionIcon>["name"];
  onPress: () => void;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];

  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.iconButton,
        {
          backgroundColor: theme.accentSurface,
          opacity: pressed ? 0.6 : 1,
        },
      ]}
    >
      <CompanionIcon color={theme.ink} name={icon} />
    </Pressable>
  );
};

export const CompanionScreenFrame = ({
  children,
  screenTestID,
  title,
  withinTabs = false,
  ...header
}: PropsWithChildren<
  Pick<
    ComponentProps<typeof GloupsScreenHeader>,
    "title" | "leading" | "testID"
  > & {
    screenTestID?: string;
    withinTabs?: boolean;
  }
>) => {
  const insets = useSafeAreaInsets();
  const colorScheme = useColorScheme() ?? "light";
  const theme = gloupsThemes[colorScheme];
  const nativeScrollInsets = withinTabs && Platform.OS === "ios";
  const router = useRouter();

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={[styles.root, { backgroundColor: theme.surface }]}
      testID={screenTestID}
    >
      <StatusBar
        barStyle={colorScheme === "dark" ? "light-content" : "dark-content"}
      />
      <LinearGradient
        colors={[
          `${gloupsColors.heroSky}${colorScheme === "light" ? "80" : "0a"}`,
          `${theme.surface}00`,
        ]}
        style={styles.root}
      >
        <ScrollView
          contentContainerStyle={[
            styles.content,
            {
              paddingBottom: 28 + (withinTabs ? 0 : insets.bottom),
              paddingLeft: 20 + insets.left,
              paddingRight: 20 + insets.right,
              paddingTop: 16 + (nativeScrollInsets ? 0 : insets.top),
            },
          ]}
          contentInsetAdjustmentBehavior={
            nativeScrollInsets ? "automatic" : "never"
          }
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
        >
          <GloupsScreenHeader
            {...header}
            title={title}
            trailing={
              withinTabs ? (
                <CompanionHeaderAction
                  icon="account"
                  label="Your account"
                  onPress={() => router.push("/account")}
                />
              ) : null
            }
          />
          {children}
        </ScrollView>
      </LinearGradient>
    </KeyboardAvoidingView>
  );
};
