import { memo } from "react";
import { Text } from "react-native";

import { Tap } from "@/components/tap";
import { useTheme } from "@/theme/use-theme";

/** One choice among a few, or one of several ticks when `multiple`: an iOS capsule, filled with the tint when on. */
const ChipButton = ({
  label,
  on,
  onPress,
  multiple = false,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  multiple?: boolean;
}) => {
  const theme = useTheme();

  return (
    <Tap
      onPress={onPress}
      accessibilityRole={multiple ? "checkbox" : "radio"}
      accessibilityState={{ checked: on, selected: on }}
      hitSlop={4}
      style={{
        alignItems: "center",
        backgroundColor: on ? theme.color.primaryFill : theme.color.card,
        borderRadius: theme.radius.pill,
        justifyContent: "center",
        minHeight: 36,
        paddingHorizontal: 14,
      }}
    >
      <Text
        maxFontSizeMultiplier={1.5}
        style={[
          theme.text.label,
          { color: on ? theme.color.onPrimary : theme.color.ink },
        ]}
      >
        {label}
      </Text>
    </Tap>
  );
};

export const Chip = memo(ChipButton);
