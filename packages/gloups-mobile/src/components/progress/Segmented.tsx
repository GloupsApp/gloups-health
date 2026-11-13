import { Pressable, Text, View } from "react-native";

import { useTheme } from "@/theme/useTheme";

/** An iOS segmented control: a sunk track, the picked segment raised on it. */
export function Segmented<Key extends string | number | null>({
  options,
  value,
  onChange,
}: {
  options: { key: Key; label: string; accessibilityLabel: string }[];
  value: Key;
  onChange: (key: Key) => void;
}) {
  const theme = useTheme();

  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: "row",
        padding: 2,
        borderRadius: 9,
        borderCurve: "continuous",
        backgroundColor: theme.color.surface,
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
            hitSlop={{ top: 8, bottom: 8 }}
            style={[
              {
                flex: 1,
                minHeight: 28,
                borderRadius: 7,
                borderCurve: "continuous",
                alignItems: "center",
                justifyContent: "center",
              },
              on && {
                backgroundColor:
                  theme.mode === "light" ? theme.color.card : theme.color.track,
                shadowColor: "#000000",
                shadowOpacity: 0.12,
                shadowRadius: 4,
                shadowOffset: { width: 0, height: 1 },
              },
            ]}
          >
            <Text
              maxFontSizeMultiplier={1.3}
              style={{
                ...(on ? theme.font.bodyHeavy : theme.font.bodyBold),
                fontSize: 15,
                color: on ? theme.color.ink : theme.color.inkOnSurface,
              }}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
