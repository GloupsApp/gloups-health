import { Text, View } from "react-native";

import { formatKcal } from "@/lib/format";
import { useTheme } from "@/theme/use-theme";

/** A day's total means nothing alone: what it was measured against comes with it. */
export const DayTotal = ({
  total,
  objective,
}: {
  total: number;
  objective: number | undefined;
}) => {
  const theme = useTheme();

  if (objective === undefined) {
    return (
      <Text
        style={{
          ...theme.font.bodyHeavy,
          color: theme.color.inkTertiary,
          fontSize: 13,
        }}
      >
        {`${formatKcal(total)}\u00A0cal`}
      </Text>
    );
  }

  return (
    <View style={{ alignItems: "center", flexDirection: "row", gap: 7 }}>
      <View
        style={{
          backgroundColor:
            total > objective ? theme.color.accent : theme.color.positive,
          borderRadius: 999,
          height: 8,
          width: 8,
        }}
      />
      <Text
        style={{
          ...theme.font.bodyHeavy,
          color: theme.color.inkTertiary,
          fontSize: 13,
        }}
      >
        {`${formatKcal(total)} / ${formatKcal(objective)}\u00A0cal`}
      </Text>
    </View>
  );
};
