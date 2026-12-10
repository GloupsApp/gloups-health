import { Text, View } from "react-native";

import { Tap } from "@/components/tap";
import { useTheme } from "@/theme/use-theme";

/** The iOS segmented control: a sunken track, the chosen segment raised on it. */
export const Segmented = <Value extends string = string>({
  options,
  value,
  onChange,
  disabled = false,
}: {
  options: { value: Value; label: string }[];
  value: Value;
  onChange: (value: Value) => void;
  disabled?: boolean;
}) => {
  const theme = useTheme();

  return (
    <View
      accessibilityRole="radiogroup"
      style={{
        backgroundColor: theme.color.track,
        borderRadius: theme.radius.pill,
        flexDirection: "row",
        padding: 2,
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
            accessibilityState={{ checked: active, disabled, selected: active }}
            hitSlop={{ bottom: 4, top: 4 }}
            style={[
              {
                alignItems: "center",
                borderRadius: theme.radius.pill,
                flex: 1,
                justifyContent: "center",
                minHeight: 36,
                paddingHorizontal: theme.space.sm,
              },
              active && {
                backgroundColor:
                  theme.mode === "dark"
                    ? theme.color.surface
                    : theme.color.card,
                shadowColor: "#000000",
                shadowOffset: { height: 1, width: 0 },
                shadowOpacity: 0.12,
                shadowRadius: 3,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
              style={[theme.text.label, { color: theme.color.ink }]}
            >
              {option.label}
            </Text>
          </Tap>
        );
      })}
    </View>
  );
};
