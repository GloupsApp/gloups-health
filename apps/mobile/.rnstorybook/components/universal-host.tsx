import { gloupsColors, Host } from "@gloups/ui";
import type { UniversalHostProps } from "@gloups/ui";
import type { Decorator } from "@storybook/react-native";
import { StyleSheet } from "react-native";

import { useCatalogTheme } from "../catalog-theme";

const styles = StyleSheet.create({
  fullWidth: { width: "100%" },
});

/** Story scaffolding only: the public controls retain Expo's original API. */
export const UniversalHost = ({ children, ...props }: UniversalHostProps) => {
  const { colorScheme } = useCatalogTheme();

  return (
    <Host
      colorScheme={colorScheme}
      ignoreSafeArea="all"
      matchContents={{ vertical: true }}
      seedColor={gloupsColors.metricBlue}
      style={styles.fullWidth}
      {...props}
    >
      {children}
    </Host>
  );
};

export const withUniversalHost: Decorator = (Story) => (
  <UniversalHost>
    <Story />
  </UniversalHost>
);
