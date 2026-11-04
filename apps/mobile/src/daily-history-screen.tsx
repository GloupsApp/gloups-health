import type { DailyHistory } from "@gloups/contracts";
import { GloupsCard, gloupsThemes } from "@gloups/ui";
import { useCallback } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";

import type { CompanionClient } from "./companion-client";
import { dayLabel, moveDay } from "./day-selection";
import type { DaySelection } from "./day-selection";
import { historyObservations } from "./history-observations";
import type { HistoryPoint } from "./history-observations";
import { useCompanionRead } from "./use-companion-read";

const styles = StyleSheet.create({
  action: { alignSelf: "flex-start", justifyContent: "center", minHeight: 44 },
  content: { gap: 14 },
  day: { gap: 6, padding: 16 },
  dayTitle: { fontSize: 16, fontWeight: "600" },
  period: {
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: 14,
  },
  periods: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});

export type HistoryPeriod = DailyHistory["period"];

const periods: readonly HistoryPeriod[] = [7, 14];

const HistoryDay = ({
  point,
  timeZone,
  onSelect,
}: {
  point: HistoryPoint;
  timeZone: string;
  onSelect: (selection: DaySelection) => void;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const selection = { date: point.date, timeZone };
  const label = dayLabel(selection);
  const facts = historyObservations(point);

  const lines = [
    `Asleep · ${facts.asleep}`,
    `Steps · ${facts.steps}`,
    `Meals · ${facts.meals}`,
    `Check-in energy · ${facts.energy}`,
    `Mood · ${facts.mood}`,
  ];

  return (
    <Pressable
      accessibilityHint="Opens the daily view and its source records"
      accessibilityLabel={[`Open ${label}`, ...lines].join(". ")}
      accessibilityRole="button"
      onPress={() => onSelect(selection)}
      style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1 })}
      testID={`history-day-${point.date}`}
    >
      <GloupsCard style={styles.day}>
        <Text style={[styles.dayTitle, { color: theme.ink }]}>{label}</Text>
        {lines.map((line) => (
          <Text key={line} style={{ color: theme.muted }}>
            {line}
          </Text>
        ))}
      </GloupsCard>
    </Pressable>
  );
};

export const DailyHistoryScreen = ({
  accountId,
  through,
  period,
  onPeriod,
  onSelect,
  onAuthenticationRequired,
}: {
  accountId: string;
  through: DaySelection;
  period: HistoryPeriod;
  onPeriod: (period: HistoryPeriod) => void;
  onSelect: (selection: DaySelection) => void;
  onAuthenticationRequired: () => void;
}) => {
  const theme = gloupsThemes[useColorScheme() ?? "light"];
  const { date, timeZone } = through;
  const start = moveDay(through, 1 - period);

  const read = useCallback(
    (client: CompanionClient, signal: AbortSignal) =>
      client.history({ date, period, timeZone }, signal),
    [date, period, timeZone]
  );

  const { reload, state } = useCompanionRead(
    accountId,
    `${date}:${timeZone}:${period}`,
    read,
    onAuthenticationRequired
  );

  return (
    <View style={styles.content}>
      <View style={styles.periods}>
        {periods.map((option) => (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: period === option }}
            key={option}
            onPress={() => onPeriod(option)}
            style={[
              styles.period,
              {
                backgroundColor:
                  period === option ? theme.accentSurface : theme.surface,
                borderColor: period === option ? theme.protein : theme.border,
              },
            ]}
          >
            <Text style={{ color: theme.ink }}>Last {option} days</Text>
          </Pressable>
        ))}
      </View>
      <Text
        accessibilityLiveRegion="polite"
        style={{ color: theme.ink }}
        testID="history-period"
      >
        {start.date} to {date} · {timeZone}
      </Text>
      <Text style={{ color: theme.muted }}>
        Meals and check-ins stay on their saved dates. Sleep uses the source
        timezone when available. Step totals use the displayed timezone.
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={reload}
        style={styles.action}
      >
        <Text style={{ color: theme.protein }}>Refresh recent days</Text>
      </Pressable>
      {state.kind === "loading" && (
        <Text style={{ color: theme.muted }}>Loading recent days…</Text>
      )}
      {state.kind === "failed" && (
        <Text style={{ color: theme.muted }}>Could not load recent days.</Text>
      )}
      {state.kind === "ready" && state.value.state === "storage_required" && (
        <Text style={{ color: theme.muted }}>
          Allow health record storage in Settings to see recent days.
        </Text>
      )}
      {state.kind === "ready" &&
        state.value.state === "ready" &&
        state.value.days.map((point) => (
          <HistoryDay
            key={point.date}
            onSelect={onSelect}
            point={point}
            timeZone={timeZone}
          />
        ))}
    </View>
  );
};
