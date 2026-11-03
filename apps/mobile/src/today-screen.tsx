import { Button, colors, Column, gloupsThemes, Host } from "@gloups/ui";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { buttonLabel } from "./button-label";
import { CheckInSection } from "./check-in-section";
import { dayLabel, localDay, moveDay, sameDay } from "./day-selection";
import type { DaySelection } from "./day-selection";

const domains = [
  { description: "No sleep data is available for this day.", label: "Sleep" },
  {
    description: "No movement data is available for this day.",
    label: "Movement",
  },
  { description: "No meal data is available for this day.", label: "Meals" },
] as const;

const styles = StyleSheet.create({
  action: { alignSelf: "stretch", width: "100%" as const },
  button: { paddingVertical: 12, width: "100%" as const },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 16,
    borderWidth: 1,
    gap: 8,
    padding: 20,
  },
  content: { gap: 16 },
  date: { color: colors.text, fontSize: 20, fontWeight: "600" },
  detail: { color: colors.text, fontSize: 16, lineHeight: 24 },
  heading: { color: colors.text, fontSize: 32, fontWeight: "700" },
  title: { color: colors.text, fontSize: 20, fontWeight: "600" },
});

const currentInstant = () => new Date();

export const TodayScreen = ({
  selection,
  onSelect,
  onAuthenticationRequired,
}: {
  selection: DaySelection;
  onSelect: (selection: DaySelection) => void;
  onAuthenticationRequired: () => void;
}) => {
  const [now, setNow] = useState(currentInstant);
  const today = localDay(now);

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(currentInstant());
    }, 30_000);

    return () => clearInterval(timer);
  }, []);

  return (
    <View style={styles.content}>
      <Text accessibilityRole="header" style={styles.heading}>
        Today
      </Text>
      <Text style={styles.date} testID="selected-day-label">
        {dayLabel(selection)}
      </Text>
      <Text style={styles.detail} testID="selected-day-context">
        {selection.date} · {selection.timeZone}
      </Text>
      {!sameDay(selection, today) && (
        <Text accessibilityLiveRegion="polite" style={styles.detail}>
          You are viewing the date and timezone shown above. Return to Today to
          use your current local day.
        </Text>
      )}
      <Host
        colorScheme="light"
        ignoreSafeArea="all"
        matchContents={{ vertical: true }}
        seedColor={gloupsThemes.light.accent}
        style={styles.action}
      >
        <Column spacing={8} style={styles.action}>
          <Button
            {...buttonLabel("Previous day")}
            onPress={() => onSelect(moveDay(selection, -1))}
            style={styles.button}
            variant="outlined"
          />
          <Button
            {...buttonLabel("Next day")}
            onPress={() => onSelect(moveDay(selection, 1))}
            style={styles.button}
            variant="outlined"
          />
          <Button
            {...buttonLabel("Return to Today")}
            onPress={() => onSelect(localDay())}
            style={styles.button}
            variant="text"
          />
        </Column>
      </Host>
      {domains.map((domain) => (
        <View key={domain.label} style={styles.card}>
          <Text accessibilityRole="header" style={styles.title}>
            {domain.label}
          </Text>
          <Text style={styles.detail}>{domain.description}</Text>
        </View>
      ))}
      <CheckInSection
        key={`${selection.date}:${selection.timeZone}`}
        onAuthenticationRequired={onAuthenticationRequired}
        selection={selection}
        today={localDay(now, selection.timeZone)}
      />
    </View>
  );
};
