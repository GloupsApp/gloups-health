import { Pressable, Text, View } from "react-native";

import { useTheme } from "@/theme/use-theme";

/** An iOS segmented control: a sunk track, the picked segment raised on it. */
export const Segmented = <Key extends string | number | null>({
  options,
  value,
  onChange,
}: {
  options: { key: Key; label: string; accessibilityLabel: string }[];
  value: Key;
  onChange: (key: Key) => void;
}) => {
  const theme = useTheme();

  return (
    <View
      accessibilityRole="tablist"
      style={{
        backgroundColor: theme.color.surface,
        borderCurve: "continuous",
        borderRadius: 9,
        flexDirection: "row",
        padding: 2,
      }}
    >
      {options.map((option) => {
        const on = option.key === value;

        return (
          <Pressable
            key={option.label}
            onPress={() => onChange(option.key)}
            accessibilityRole="tab"
            accessibilityLabel={option.accessibilityLabel}
            accessibilityState={{ selected: on }}
            // A 28 pt segment, reached from 44 pt like every other target.
            hitSlop={{ bottom: 8, top: 8 }}
            style={[
              {
                alignItems: "center",
                borderCurve: "continuous",
                borderRadius: 7,
                flex: 1,
                justifyContent: "center",
                minHeight: 28,
              },
              on && {
                backgroundColor:
                  theme.mode === "light" ? theme.color.card : theme.color.track,
                shadowColor: "#000000",
                shadowOffset: { height: 1, width: 0 },
                shadowOpacity: 0.12,
                shadowRadius: 4,
              },
            ]}
          >
            <Text
              maxFontSizeMultiplier={1.3}
              style={{
                ...(on ? theme.font.bodyHeavy : theme.font.bodyBold),
                color: on ? theme.color.ink : theme.color.inkOnSurface,
                fontSize: 15,
              }}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
};
