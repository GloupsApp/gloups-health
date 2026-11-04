import { Button, gloupsThemes, Host, Picker } from "@gloups/ui";
import { useRouter } from "expo-router";
import { useState } from "react";
import {
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { buttonLabel } from "../button-label";
import { createBrief, requestFollowUp } from "./companion.ts";
import type { FollowUp, FollowUpChoice } from "./companion.ts";
import { fixtures } from "./fixtures.ts";
import { fixtureIdSchema, uncertaintyText } from "./model.ts";
import type { Citation, Domain, FixtureId } from "./model.ts";

const styles = StyleSheet.create({
  body: { fontSize: 17, lineHeight: 26 },
  button: { minHeight: 48, paddingVertical: 12, width: "100%" as const },
  card: { borderRadius: 20, borderWidth: 1, gap: 12, padding: 20 },
  container: { gap: 20, padding: 24, paddingBottom: 40 },
  heading: { fontSize: 30, fontWeight: "600", lineHeight: 38 },
  host: { alignSelf: "stretch", width: "100%" },
  kicker: { fontSize: 13, fontWeight: "700", letterSpacing: 1.5 },
  root: { flex: 1 },
  section: { gap: 12 },
  source: { fontSize: 13, lineHeight: 20 },
  sources: { gap: 6 },
  title: { fontSize: 20, fontWeight: "600", lineHeight: 28 },
});

const domainLabels = {
  energy: "Energy",
  meals: "Meals",
  mood: "Mood",
  movement: "Movement",
  sleep: "Sleep",
} satisfies Record<Domain, string>;

const followUpLabels = {
  observation: "Observation explained",
  suggestion: "Suggestion explained",
  unavailable: "No current observation",
} satisfies Record<FollowUp["kind"], string>;

const followUpChoices = [
  { choice: "explain-observation", label: "Explain the first observation" },
  { choice: "explain-suggestion", label: "Explain the suggestion" },
] satisfies { choice: FollowUpChoice; label: string }[];

const Sources = ({
  citations,
  color,
}: {
  citations: readonly Citation[];
  color: string;
}) => (
  <View style={styles.sources}>
    {citations.map((citation) => (
      <Text key={citation.recordId} style={[styles.source, { color }]}>
        {`${citation.source} · ${citation.date}\n${citation.recordId}`}
      </Text>
    ))}
  </View>
);

export const CompanionExampleScreen = () => {
  const router = useRouter();
  const appearance = useColorScheme() === "dark" ? "dark" : "light";
  const theme = gloupsThemes[appearance];
  const [fixtureId, setFixtureId] = useState<FixtureId>("complete");
  const [followUp, setFollowUp] = useState<FollowUp | null>(null);
  const fixture = fixtures[fixtureId];
  const brief = createBrief(fixtureId);
  const textColor = { color: theme.ink };

  const cardColor = {
    backgroundColor: theme.surface,
    borderColor: theme.border,
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={styles.container}>
        <Host
          colorScheme={appearance}
          ignoreSafeArea="all"
          matchContents={{ vertical: true }}
          seedColor={theme.accent}
          style={styles.host}
        >
          <Button
            {...buttonLabel("Back to Gloups")}
            onPress={() => {
              if (router.canGoBack()) {
                router.back();
              } else {
                router.replace("/");
              }
            }}
            style={styles.button}
            variant="text"
          />
        </Host>
        <View style={styles.section}>
          <Text style={[styles.kicker, { color: theme.muted }]}>
            FICTIONAL EXAMPLE
          </Text>
          <Text accessibilityRole="header" style={[styles.heading, textColor]}>
            A companion for the day
          </Text>
          <Text style={[styles.body, textColor]}>
            Explore a brief made from fictional records. This example uses no
            account data, storage permission, or AI service.
          </Text>
          <Text style={[styles.body, textColor]}>Choose a fictional day</Text>
          <Host
            colorScheme={appearance}
            ignoreSafeArea="all"
            matchContents={{ vertical: true }}
            seedColor={theme.accent}
            style={styles.host}
          >
            <Picker
              onValueChange={(next) => {
                setFixtureId(next);
                setFollowUp(null);
              }}
              selectedValue={fixtureId}
              testID="companion-fixture-picker"
            >
              {fixtureIdSchema.options.map((id) => (
                <Picker.Item key={id} label={fixtures[id].label} value={id} />
              ))}
            </Picker>
          </Host>
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.title, textColor]}
            testID="companion-selected-day"
          >
            {`${fixture.label} · ${fixture.date}`}
          </Text>
        </View>

        <View style={styles.section}>
          <Text accessibilityRole="header" style={[styles.title, textColor]}>
            Observations
          </Text>
          {brief.observations.length === 0 && (
            <Text style={[styles.body, textColor]}>
              There are no supported observations for this fictional day.
            </Text>
          )}
          {brief.observations.map((observation) => (
            <View
              key={observation.domain}
              style={[styles.card, cardColor]}
              testID={`companion-observation-${observation.domain}`}
            >
              <Text style={[styles.title, textColor]}>
                {domainLabels[observation.domain]}
              </Text>
              <Text style={[styles.body, textColor]}>{observation.text}</Text>
              <Sources citations={observation.citations} color={theme.muted} />
            </View>
          ))}
        </View>

        <View style={[styles.card, cardColor]} testID="companion-uncertainty">
          <Text accessibilityRole="header" style={[styles.title, textColor]}>
            What remains uncertain
          </Text>
          <Text style={[styles.body, textColor]}>
            These records cannot establish a cause, a health conclusion, or a
            trend.
          </Text>
          {brief.uncertainty.map((uncertainty) => (
            <View
              key={`${uncertainty.domain}-${uncertainty.kind}`}
              style={styles.section}
            >
              <Text style={[styles.body, textColor]}>
                {uncertaintyText(uncertainty)}
              </Text>
              <Sources citations={uncertainty.citations} color={theme.muted} />
            </View>
          ))}
        </View>

        <View style={[styles.card, cardColor]} testID="companion-suggestion">
          <Text accessibilityRole="header" style={[styles.title, textColor]}>
            {brief.suggestion.label}
          </Text>
          <Text style={[styles.body, textColor]}>{brief.suggestion.text}</Text>
          <Text style={[styles.source, { color: theme.muted }]}>
            Optional. This example does not save an action.
          </Text>
        </View>

        <View style={styles.section}>
          <Text accessibilityRole="header" style={[styles.title, textColor]}>
            Ask a follow-up
          </Text>
          {followUpChoices.map(({ choice, label }) => (
            <Host
              colorScheme={appearance}
              ignoreSafeArea="all"
              key={choice}
              matchContents={{ vertical: true }}
              seedColor={theme.accent}
              style={styles.host}
            >
              <Button
                {...buttonLabel(label)}
                onPress={() => {
                  const result = requestFollowUp({ choice, fixtureId });

                  if (result.kind === "ready") {
                    setFollowUp(result.followUp);
                  }
                }}
                style={styles.button}
                variant="outlined"
              />
            </Host>
          ))}
          {followUp && (
            <View
              accessibilityLiveRegion="polite"
              style={[styles.card, cardColor]}
              testID="companion-follow-up"
            >
              <Text style={[styles.title, textColor]}>
                {followUpLabels[followUp.kind]}
              </Text>
              <Text style={[styles.body, textColor]}>{followUp.text}</Text>
              <Sources citations={followUp.citations} color={theme.muted} />
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};
