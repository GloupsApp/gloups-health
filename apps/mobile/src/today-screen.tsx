import {
  GloupsCard,
  gloupsCardThemes,
  gloupsColors,
  gloupsThemes,
} from "@gloups/ui";
import { useEffect, useState } from "react";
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
import { dayLabel, localDay, moveDay, sameDay } from "./day-selection";
import type { DaySelection } from "./day-selection";

const domains = [
  {
    color: gloupsColors.paperWarm,
    description: "No meal data is available for this day.",
    icon: "meals",
    label: "Meals",
  },
] as const;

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
  domain: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
    minHeight: 60,
    paddingVertical: 12,
  },
  domainLabel: { flex: 1, fontSize: 15, fontWeight: "500" },
  group: { paddingHorizontal: 16 },
  section: { gap: 12 },
  sectionTitle: { fontSize: 19, fontWeight: "600" },
  tile: {
    alignItems: "center",
    borderRadius: 11,
    height: 34,
    justifyContent: "center",
    width: 34,
  },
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
  selection,
  onSelect,
  onAuthenticationRequired,
}: {
  accountId: string;
  selection: DaySelection;
  onSelect: (selection: DaySelection) => void;
  onAuthenticationRequired: () => void;
}) => {
  const [now, setNow] = useState(currentInstant);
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
      </View>
      <CheckInSection
        key={`${selection.date}:${selection.timeZone}`}
        onAuthenticationRequired={onAuthenticationRequired}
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
        <AppleHealthSleepCard
          accountId={accountId}
          key={`${accountId}:${selection.timeZone}`}
          onAuthenticationRequired={onAuthenticationRequired}
          timeZone={selection.timeZone}
        />
        <AppleHealthMovementCard
          accountId={accountId}
          key={`movement:${accountId}:${selection.date}:${selection.timeZone}`}
          onAuthenticationRequired={onAuthenticationRequired}
          selection={selection}
        />
        <AppleHealthWorkoutCard
          accountId={accountId}
          key={`workouts:${accountId}:${selection.date}:${selection.timeZone}`}
          onAuthenticationRequired={onAuthenticationRequired}
          selection={selection}
        />
        <GloupsCard style={styles.group}>
          {domains.map((domain, index) => (
            <View
              accessibilityLabel={domain.description}
              accessible
              key={domain.label}
              style={[
                styles.domain,
                index > 0 && {
                  borderTopColor: theme.border,
                  borderTopWidth: StyleSheet.hairlineWidth,
                },
              ]}
            >
              <View
                style={[
                  styles.tile,
                  {
                    backgroundColor:
                      colorScheme === "light"
                        ? `${domain.color}60`
                        : theme.accentSurface,
                  },
                ]}
              >
                <CompanionIcon color={theme.ink} name={domain.icon} size={19} />
              </View>
              <Text style={[styles.domainLabel, { color: theme.ink }]}>
                {domain.label}
              </Text>
              <Text style={[styles.detail, { color: theme.muted }]}>
                No data available
              </Text>
            </View>
          ))}
        </GloupsCard>
      </View>
    </View>
  );
};
