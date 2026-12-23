import { StyleSheet, Text, View } from "react-native";

import { NumberField } from "@/components/number-field";
import { useTheme } from "@/theme/use-theme";

/** A body-measurement form row: label on the left, numeric input and optional unit on the right. */
export const MeasureRow = ({
  label,
  value,
  onChange,
  suffix,
  accessibilityLabel,
  wrong = false,
  first = false,
  minHeight = 48,
  minFieldWidth = 60,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  suffix?: string;
  accessibilityLabel: string;
  wrong?: boolean;
  first?: boolean;
  minHeight?: number;
  minFieldWidth?: number;
}) => {
  const theme = useTheme();

  return (
    <View style={{ paddingLeft: theme.space.lg }}>
      <View
        style={{
          alignItems: "center",
          borderTopColor: theme.color.line,
          borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
          flexDirection: "row",
          gap: theme.space.sm,
          minHeight,
          paddingRight: theme.space.lg,
        }}
      >
        <Text style={[theme.text.body, { color: theme.color.ink, flex: 1 }]}>
          {label}
        </Text>
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: theme.space.xs,
          }}
        >
          <NumberField
            value={value}
            onChange={onChange}
            accessibilityLabel={accessibilityLabel}
            style={[
              theme.text.body,
              {
                color: wrong ? theme.color.danger : theme.color.ink,
                minHeight: 44,
                minWidth: minFieldWidth,
                padding: 0,
                textAlign: "right",
              },
            ]}
          />
          {suffix !== undefined && (
            <Text
              style={[theme.text.body, { color: theme.color.inkSecondary }]}
            >
              {suffix}
            </Text>
          )}
        </View>
      </View>
    </View>
  );
};
