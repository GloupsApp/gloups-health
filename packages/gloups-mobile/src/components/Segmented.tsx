import { Text, View } from "react-native";

import { Tap } from "@/components/Tap";
import { useTheme } from "@/theme/useTheme";

/** The iOS segmented control: a sunken track, the chosen segment raised on it. */
export function Segmented({
  options,
  value,
  onChange,
  disabled = false,
}: {
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      style={{
        flexDirection: "row",
        padding: 2,
        borderRadius: theme.radius.pill,
        backgroundColor: theme.color.track,
      }}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Tap
            key={option.value}
            onPress={() => onChange(option.value)}
            disabled={disabled}
            accessibilityRole="radio"
            accessibilityState={{ selected: active, checked: active, disabled }}
            hitSlop={{ top: 4, bottom: 4 }}
            style={[
              {
                flex: 1,
                minHeight: 36,
                paddingHorizontal: theme.space.sm,
                borderRadius: theme.radius.pill,
                alignItems: "center",
                justifyContent: "center",
              },
              active && {
                backgroundColor:
                  theme.mode === "dark"
                    ? theme.color.surface
                    : theme.color.card,
                shadowColor: "#000000",
                shadowOpacity: 0.12,
                shadowRadius: 3,
                shadowOffset: { width: 0, height: 1 },
              },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[theme.text.label, { color: theme.color.ink }]}
            >
              {option.label}
            </Text>
          </Tap>
        );
      })}
    </View>
  );
}
