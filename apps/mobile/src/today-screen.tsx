import { gloupsCardThemes, gloupsThemes } from "@gloups/ui";
import { useCallback, useEffect, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";

import { AppleHealthMovementCard } from "./apple-health-movement-card";
import { AppleHealthSleepCard } from "./apple-health-sleep-card";
import { AppleHealthWorkoutCard } from "./apple-health-workout-card";
import { CheckInSection } from "./check-in-section";
import { CompanionIcon } from "./companion-icon";
import { DailyContextCard } from "./daily-context-card";
import { dayLabel, localDay, moveDay, sameDay } from "./day-selection";
import type { DaySelection } from "./day-selection";
import { MealSection } from "./meal-section";
import type { TodayAppleHealth } from "./today-apple-health-store";

const styles = StyleSheet.create({
  arrow: {
    alignItems: "center",
    borderRadius: 22,
    justifyContent: "center",
    minHeight: 44,
    minWidth: 44,
  },
  content: { gap: 20 },
  context: { gap: 6 },
  date: { fontSize: 17, fontWeight: "600", lineHeight: 24 },
  dateActions: { alignItems: "center", flexDirection: "row", gap: 6 },
  dayActions: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 4,
  },
  detail: { fontSize: 13, lineHeight: 20 },
  section: { gap: 12 },
  sectionTitle: { fontSize: 19, fontWeight: "600" },
  todayAction: {
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: 4,
  },
  todayLabel: { fontSize: 14, fontWeight: "600" },
});

const currentInstant = () => new Date();

export const TodayScreen = ({
  accountId,
  appleHealth,
  selection,
  onBrowseHistory,
  onSelect,
  onAuthenticationRequired,
}: {
  accountId: string;
  appleHealth: TodayAppleHealth;
  selection: DaySelection;
  onBrowseHistory: () => void;
  onSelect: (selection: DaySelection) => void;
  onAuthenticationRequired: () => void;
}) => {
  const [now, setNow] = useState(currentInstant);
  const [revision, setRevision] = useState(0);

  const handleChanged = useCallback(
    () => setRevision((current) => current + 1),
    []
  );

  const sleep = appleHealth.sleep.view;
  const movement = appleHealth.movement.view;
  const sleepRevision = sleep?.state === "ready" ? sleep.sourceRevision : null;

  const movementRevision =
    movement?.state === "ready" ? movement.sourceRevision : null;

  const colorScheme = useColorScheme() ?? "light";
  const theme = gloupsThemes[colorScheme];
  const cardTheme = gloupsCardThemes[colorScheme];
  const today = localDay(now);

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(currentInstant());
    }, 30_000);

    return () => clearInterval(timer);
  }, []);

  return (
    <View style={styles.content}>
      <View style={styles.context}>
        <Text
          style={[styles.date, { color: theme.ink }]}
          testID="selected-day-label"
        >
          {dayLabel(selection)}
        </Text>
        <Text
          style={[styles.detail, { color: theme.muted }]}
          testID="selected-day-context"
        >
          {selection.date} · {selection.timeZone}
        </Text>
        <View style={styles.dayActions}>
          <View style={styles.dateActions}>
            <Pressable
              accessibilityLabel="Previous day"
              accessibilityRole="button"
              onPress={() => onSelect(moveDay(selection, -1))}
              style={({ pressed }) => [
                styles.arrow,
                {
                  backgroundColor: pressed
                    ? theme.accentSurface
                    : cardTheme.background,
                },
              ]}
            >
              <CompanionIcon color={theme.ink} name="back" size={20} />
            </Pressable>
            <Pressable
              accessibilityLabel="Next day"
              accessibilityRole="button"
              onPress={() => onSelect(moveDay(selection, 1))}
              style={({ pressed }) => [
                styles.arrow,
                {
                  backgroundColor: pressed
                    ? theme.accentSurface
                    : cardTheme.background,
                },
              ]}
            >
              <CompanionIcon color={theme.ink} name="next" size={20} />
            </Pressable>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => onSelect(localDay())}
            style={({ pressed }) => [
              styles.todayAction,
              { opacity: pressed ? 0.6 : 1 },
            ]}
          >
            <Text style={[styles.todayLabel, { color: theme.protein }]}>
              Return to Today
            </Text>
          </Pressable>
        </View>
        {!sameDay(selection, today) && (
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.detail, { color: theme.muted }]}
          >
            You are viewing the date and timezone shown above.
          </Text>
        )}
        <Pressable
          accessibilityRole="button"
          onPress={onBrowseHistory}
          style={styles.todayAction}
        >
          <Text style={[styles.todayLabel, { color: theme.protein }]}>
            Browse recent days
          </Text>
        </Pressable>
      </View>
      <DailyContextCard
        accountId={accountId}
        key={`context:${selection.date}:${selection.timeZone}`}
        onAuthenticationRequired={onAuthenticationRequired}
        refresh={`${revision}:${sleepRevision ?? ""}:${movementRevision ?? ""}`}
        selection={selection}
      />
      <CheckInSection
        key={`${selection.date}:${selection.timeZone}`}
        onAuthenticationRequired={onAuthenticationRequired}
        onChanged={handleChanged}
        selection={selection}
        today={localDay(now, selection.timeZone)}
      />
      <View style={styles.section}>
        <Text
          accessibilityRole="header"
          style={[styles.sectionTitle, { color: theme.ink }]}
        >
          Your day
        </Text>
        <AppleHealthSleepCard state={appleHealth.sleep} />
        <AppleHealthMovementCard state={appleHealth.movement} />
        <AppleHealthWorkoutCard
          key={`${selection.date}:${selection.timeZone}`}
          state={appleHealth.workouts}
          timeZone={selection.timeZone}
        />
        <MealSection
          accountId={accountId}
          key={`meals:${selection.date}:${selection.timeZone}`}
          onAuthenticationRequired={onAuthenticationRequired}
          onChanged={handleChanged}
          selection={selection}
        />
      </View>
    </View>
  );
};
