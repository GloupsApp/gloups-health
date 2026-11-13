import { ActivityIndicator, Text } from "react-native";
import type { StyleProp, ViewStyle } from "react-native";

import { Icon } from "@/components/icon";
import type { IconName } from "@/components/icon";
import { Tap } from "@/components/tap";
import { useTheme } from "@/theme/use-theme";

type Theme = ReturnType<typeof useTheme>;

type Variant = "primary" | "secondary" | "ghost" | "danger";

const INK: Record<Variant, (theme: Theme) => string> = {
  danger: (theme) => theme.color.danger,
  ghost: (theme) => theme.color.accentText,
  primary: (theme) => theme.color.onPrimary,
  secondary: (theme) => theme.color.inkOnSurface,
};

const FILL: Record<Variant, (theme: Theme) => string> = {
  danger: (theme) => theme.color.surface,
  ghost: () => "transparent",
  primary: (theme) => theme.color.primaryFill,
  secondary: (theme) => theme.color.surface,
};

/**
 * The one button, an iOS capsule. Large closes a screen or a sheet; compact sits
 * in a row and keeps a 44 pt target through its hit slop.
 * Loading keeps the label in place and refuses a second tap.
 */
export const Button = ({
  label,
  onPress,
  variant = "primary",
  size = "large",
  icon,
  loading = false,
  disabled = false,
  haptic = false,
  accessibilityLabel,
  accessibilityHint,
  maxFontSizeMultiplier = 1.3,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: Variant;
  size?: "large" | "compact";
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  haptic?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  maxFontSizeMultiplier?: number;
  style?: StyleProp<ViewStyle>;
}) => {
  const theme = useTheme();
  const large = size === "large";

  const ink = INK[variant](theme);

  return (
    <Tap
      onPress={onPress}
      haptic={haptic}
      disabled={disabled || loading}
      // A loading button shows its spinner, not the faded disabled look.
      dim={!loading}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ busy: loading, disabled: disabled || loading }}
      hitSlop={large ? undefined : 5}
      style={[
        {
          alignItems: "center",
          backgroundColor: FILL[variant](theme),
          borderRadius: theme.radius.pill,
          flexDirection: "row",
          gap: theme.space.sm,
          justifyContent: "center",
          minHeight: large ? 50 : 34,
          paddingHorizontal: large ? 20 : 14,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={ink} />
      ) : (
        icon !== undefined && (
          <Icon name={icon} color={ink} size={large ? 19 : 15} weight="bold" />
        )
      )}
      <Text
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        style={[
          large ? theme.text.button : theme.text.label,
          { color: ink, flexShrink: 1, textAlign: "center" },
        ]}
      >
        {label}
      </Text>
    </Tap>
  );
};
