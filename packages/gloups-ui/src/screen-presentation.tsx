import type { PropsWithChildren, ReactNode } from "react";
import { StyleSheet, Text, useColorScheme, View } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";

import { gloupsCardThemes, gloupsThemes } from "./tokens";
import type { GloupsColorScheme } from "./tokens";

const styles = StyleSheet.create({
  card: { borderRadius: 20 },
  header: {
    alignItems: "center",
    flexDirection: "row",
    gap: 16,
  },
  title: { flex: 1, fontSize: 32, fontWeight: "700", letterSpacing: -0.8 },
});

export const GloupsScreenHeader = ({
  title,
  leading,
  trailing,
  testID,
  colorScheme,
}: {
  title: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  testID?: string;
  colorScheme?: GloupsColorScheme;
}) => {
  const systemScheme = useColorScheme();
  const theme = gloupsThemes[colorScheme ?? systemScheme ?? "light"];

  return (
    <View style={styles.header}>
      {leading}
      <Text
        accessibilityRole="header"
        style={[styles.title, { color: theme.ink }]}
        testID={testID}
      >
        {title}
      </Text>
      {trailing}
    </View>
  );
};

export const GloupsCard = ({
  children,
  style,
  colorScheme,
}: PropsWithChildren<{
  colorScheme?: GloupsColorScheme;
  style?: StyleProp<ViewStyle>;
}>) => {
  const systemScheme = useColorScheme();
  const theme = gloupsCardThemes[colorScheme ?? systemScheme ?? "light"];

  return (
    <View style={[styles.card, { backgroundColor: theme.background }, style]}>
      {children}
    </View>
  );
};
