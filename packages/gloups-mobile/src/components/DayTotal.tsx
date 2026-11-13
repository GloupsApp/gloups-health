import { Text, View } from "react-native";

import { formatKcal } from "@/lib/format";
import { useTheme } from "@/theme/useTheme";

/** A day's total means nothing alone: what it was measured against comes with it. */
export function DayTotal({
  total,
  objective,
}: {
  total: number;
  objective: number | undefined;
}) {
  const theme = useTheme();

  if (objective === undefined) {
    return (
      <Text
        style={{
          ...theme.font.bodyHeavy,
          fontSize: 13,
          color: theme.color.inkTertiary,
        }}
      >
        {`${formatKcal(total)}\u00a0cal`}
      </Text>
    );
  }

  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
      <View
        style={{
          width: 8,
          height: 8,
          borderRadius: 999,
          backgroundColor:
            total > objective ? theme.color.accent : theme.color.positive,
        }}
      />
      <Text
        style={{
          ...theme.font.bodyHeavy,
          fontSize: 13,
          color: theme.color.inkTertiary,
        }}
      >
        {`${formatKcal(total)} / ${formatKcal(objective)}\u00a0cal`}
      </Text>
    </View>
  );
}
