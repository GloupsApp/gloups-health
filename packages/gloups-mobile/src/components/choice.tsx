import { memo } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/components/icon";
import type { IconName } from "@/components/icon";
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

/** A small count with minus and plus either side, bounded both ways. */
const StepperControl = ({
  value,
  min,
  max,
  unit,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  /** Read after the figure: "personne" becomes "personnes" past one. */
  unit: string;
  onChange: (value: number) => void;
}) => {
  const theme = useTheme();

  const button = (delta: number, icon: IconName, label: string) => {
    const disabled = value + delta < min || value + delta > max;

    return (
      <Tap
        disabled={disabled}
        onPress={() => onChange(value + delta)}
        accessibilityLabel={label}
        style={{
          alignItems: "center",
          backgroundColor: theme.color.card,
          borderRadius: theme.radius.pill,
          height: 44,
          justifyContent: "center",
          width: 44,
        }}
      >
        <Icon name={icon} size={18} weight="bold" />
      </Tap>
    );
  };

  return (
    <View style={{ alignItems: "center", flexDirection: "row", gap: 14 }}>
      {button(-1, "minus", "Moins")}
      <Text
        style={{
          minWidth: 110,
          textAlign: "center",
          ...theme.font.rounded,
          color: theme.color.ink,
          fontSize: 17,
          fontWeight: "600",
        }}
      >
        {`${value} ${value > 1 ? `${unit}s` : unit}`}
      </Text>
      {button(1, "plus", "Plus")}
    </View>
  );
};

export const Stepper = memo(StepperControl);
