import { Text, View } from "react-native";

import { Tap } from "@/components/tap";
import { useTheme } from "@/theme/use-theme";

/** The iOS segmented control: a sunken track, the chosen segment raised on it. */
export const Segmented = <Value extends string | number | null = string>({
  options,
  value,
  onChange,
  disabled = false,
  role = "radio",
  compact = false,
}: {
  options: { value: Value; label: string; accessibilityLabel?: string }[];
  value: Value;
  onChange: (value: Value) => void;
  disabled?: boolean;
  /** "tab" when the segments switch what a card shows, "radio" when they pick a setting. */
  role?: "radio" | "tab";
  /** The smaller control that sits in a card's header. */
  compact?: boolean;
}) => {
  const theme = useTheme();

  return (
    <View
      accessibilityRole={role === "tab" ? "tablist" : "radiogroup"}
      style={{
        backgroundColor: compact ? theme.color.surface : theme.color.track,
        borderCurve: "continuous",
        borderRadius: compact ? 9 : theme.radius.pill,
        flexDirection: "row",
        padding: 2,
      }}
    >
      {options.map((option) => {
        const active = option.value === value;

        return (
          <Tap
            key={String(option.value)}
            onPress={() => onChange(option.value)}
            disabled={disabled}
            accessibilityRole={role}
            accessibilityLabel={option.accessibilityLabel}
            accessibilityState={
              role === "tab"
                ? { disabled, selected: active }
                : { checked: active, disabled, selected: active }
            }
            // A compact segment is 28 pt, reached from 44 pt like every other target.
            hitSlop={compact ? { bottom: 8, top: 8 } : { bottom: 4, top: 4 }}
            style={[
              {
                alignItems: "center",
                borderCurve: "continuous",
                borderRadius: compact ? 7 : theme.radius.pill,
                flex: 1,
                justifyContent: "center",
                minHeight: compact ? 28 : 36,
                paddingHorizontal: theme.space.sm,
              },
              active && {
                backgroundColor:
                  theme.mode === "light"
                    ? theme.color.card
                    : compact
                      ? theme.color.track
                      : theme.color.surface,
                shadowColor: "#000000",
                shadowOffset: { height: 1, width: 0 },
                shadowOpacity: 0.12,
                shadowRadius: compact ? 4 : 3,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
              maxFontSizeMultiplier={compact ? 1.3 : undefined}
              style={
                compact
                  ? {
                      ...(active ? theme.font.bodyHeavy : theme.font.bodyBold),
                      color: active
                        ? theme.color.ink
                        : theme.color.inkOnSurface,
                      fontSize: 15,
                    }
                  : [theme.text.label, { color: theme.color.ink }]
              }
            >
              {option.label}
            </Text>
          </Tap>
        );
      })}
    </View>
  );
};
