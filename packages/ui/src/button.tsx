"use client";

import { ActivityIndicator, Pressable, StyleSheet, Text } from "react-native";

import type { ButtonProps } from "./button.types";
import { useButtonState } from "./use-button-state";

const styles = StyleSheet.create({
  base: {
    alignItems: "center",
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    gap: 10,
    justifyContent: "center",
    minHeight: 52,
    minWidth: 48,
    paddingHorizontal: 24,
    paddingVertical: 14,
  },
  fullWidth: { alignSelf: "stretch" },
  intrinsic: { alignSelf: "flex-start" },
  label: {
    flexShrink: 1,
    fontSize: 17,
    fontWeight: "600",
    textAlign: "center",
  },
});

// Web/default renderer. Metro selects the SwiftUI or Compose sibling on devices.
export const Button = (props: ButtonProps) => {
  const {
    fullWidth = true,
    loading = false,
    testID,
    variant = "primary",
  } = props;

  const { accent, blocked, foreground, handlePress, label, palette } =
    useButtonState(props);

  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ busy: loading, disabled: blocked }}
      aria-busy={loading}
      disabled={blocked}
      onPress={handlePress}
      style={({ pressed }) => [
        styles.base,
        fullWidth ? styles.fullWidth : styles.intrinsic,
        {
          backgroundColor: variant === "primary" ? accent : "transparent",
          borderColor: variant === "secondary" ? palette.border : "transparent",
          opacity: pressed ? 0.76 : 1,
        },
        blocked && {
          backgroundColor:
            variant === "primary" ? palette.disabled : "transparent",
        },
      ]}
      testID={testID}
    >
      {loading && (
        <ActivityIndicator
          accessible={false}
          aria-hidden
          color={foreground}
          size="small"
        />
      )}
      <Text style={[styles.label, { color: foreground }]}>{label}</Text>
    </Pressable>
  );
};
