"use client";

import {
  Button as FilledButton,
  CircularProgressIndicator,
  Host,
  OutlinedButton,
  Row,
  Text,
  TextButton,
} from "@expo/ui/jetpack-compose";
import {
  defaultMinSize,
  fillMaxWidth,
  semantics,
  size,
  testID as testIDModifier,
} from "@expo/ui/jetpack-compose/modifiers";
import { StyleSheet } from "react-native";

import type { ButtonProps } from "./button.types";
import { useButtonState } from "./use-button-state";

const styles = StyleSheet.create({
  fullWidth: { alignSelf: "stretch" },
  intrinsic: { alignSelf: "flex-start" },
  label: { fontSize: 17, fontWeight: "600", textAlign: "center" },
});

const nativeButtons = {
  primary: FilledButton,
  secondary: OutlinedButton,
  tertiary: TextButton,
};

export const Button = (props: ButtonProps) => {
  const {
    fullWidth = true,
    loading = false,
    testID,
    variant = "primary",
  } = props;

  const { accent, blocked, foreground, handlePress, label, palette, scheme } =
    useButtonState(props);

  const NativeButton = nativeButtons[variant];

  return (
    <Host
      colorOverrides={{
        background: palette.background,
        error: palette.destructive,
        onBackground: palette.text,
        onError: palette.onDestructive,
        onPrimary: palette.onPrimary,
        onSurface: palette.text,
        outline: palette.border,
        primary: palette.primary,
        surface: palette.surface,
      }}
      colorScheme={scheme}
      matchContents={fullWidth ? { vertical: true } : true}
      seedColor={accent}
      style={fullWidth ? styles.fullWidth : styles.intrinsic}
    >
      <NativeButton
        colors={{
          containerColor: variant === "primary" ? accent : "transparent",
          contentColor: foreground,
          disabledContainerColor:
            variant === "primary" ? palette.disabled : "transparent",
          disabledContentColor: palette.onDisabled,
        }}
        contentPadding={{ bottom: 14, end: 24, start: 24, top: 14 }}
        enabled={!blocked}
        modifiers={[
          defaultMinSize({ minHeight: 52, minWidth: 48 }),
          ...(fullWidth ? [fillMaxWidth()] : []),
          semantics({ contentDescription: label }),
          ...(testID === undefined ? [] : [testIDModifier(testID)]),
        ]}
        onClick={handlePress}
      >
        <Row
          horizontalArrangement={{ spacedBy: 10 }}
          verticalAlignment="center"
        >
          {loading && (
            <CircularProgressIndicator
              color={palette.onDisabled}
              modifiers={[size(18, 18)]}
              strokeWidth={2}
            />
          )}
          <Text style={styles.label}>{label}</Text>
        </Row>
      </NativeButton>
    </Host>
  );
};
