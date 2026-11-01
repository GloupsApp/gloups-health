"use client";

import {
  Button as NativeButton,
  Host,
  HStack,
  ProgressView,
  Text,
} from "@expo/ui/swift-ui";
import {
  accessibilityHidden,
  accessibilityLabel,
  buttonStyle,
  controlSize,
  disabled as disabledModifier,
  font,
  foregroundStyle,
  frame,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { StyleSheet } from "react-native";

import type { ButtonProps } from "./button.types";
import { useButtonState } from "./use-button-state";

const styles = StyleSheet.create({
  fullWidth: { alignSelf: "stretch" },
  intrinsic: { alignSelf: "flex-start" },
});

const nativeStyles = {
  primary: "borderedProminent",
  secondary: "bordered",
  tertiary: "borderless",
} as const;

export const Button = (props: ButtonProps) => {
  const {
    fullWidth = true,
    loading = false,
    testID,
    tone = "default",
    variant = "primary",
  } = props;

  const { accent, blocked, foreground, handlePress, label, scheme } =
    useButtonState(props);

  const nativeProps: Pick<ButtonProps, "testID"> = {};

  if (testID !== undefined) {
    nativeProps.testID = testID;
  }

  const labelFrame: Parameters<typeof frame>[0] = {
    minHeight: variant === "tertiary" ? 48 : 28,
  };

  if (fullWidth) {
    labelFrame.maxWidth = Infinity;
  }

  return (
    <Host
      colorScheme={scheme}
      ignoreSafeArea="all"
      matchContents={fullWidth ? { vertical: true } : true}
      seedColor={accent}
      style={fullWidth ? styles.fullWidth : styles.intrinsic}
    >
      <NativeButton
        {...nativeProps}
        modifiers={[
          buttonStyle(nativeStyles[variant]),
          controlSize("large"),
          tint(accent),
          disabledModifier(blocked),
          accessibilityLabel(label),
        ]}
        onPress={handlePress}
        role={tone === "destructive" ? "destructive" : "default"}
      >
        <HStack modifiers={[frame(labelFrame)]} spacing={10}>
          {loading && (
            <ProgressView
              modifiers={[
                accessibilityHidden(),
                controlSize("small"),
                tint(foreground),
              ]}
            />
          )}
          <Text
            modifiers={[
              font({ textStyle: "body", weight: "semibold" }),
              foregroundStyle(foreground),
            ]}
          >
            {label}
          </Text>
        </HStack>
      </NativeButton>
    </Host>
  );
};
