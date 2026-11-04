import { gloupsCardThemes, gloupsColors, gloupsThemes } from "@gloups/ui";
import { useRouter } from "expo-router";
import {
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";

import { useAccount } from "./account-context";
import { AccountStatusScreen } from "./auth-route-screen";
import { CompanionIcon } from "./companion-icon";
import { CompanionScreenFrame } from "./companion-screen-frame";
import { CompanionSettingsScreen } from "./companion-settings-screen";
import { useCompanionSettings } from "./use-companion-settings";

const styles = StyleSheet.create({
  explore: { gap: 12, marginTop: 28 },
  exploreRow: {
    alignItems: "center",
    borderRadius: 20,
    flexDirection: "row",
    gap: 12,
    minHeight: 76,
    padding: 16,
  },
  label: { fontSize: 15, fontWeight: "600", lineHeight: 22 },
  rowCopy: { flex: 1, gap: 3 },
  sectionLabel: { fontSize: 13, fontWeight: "500" },
  tile: {
    alignItems: "center",
    backgroundColor: gloupsColors.paperWarm,
    borderRadius: 12,
    height: 40,
    justifyContent: "center",
    width: 40,
  },
});

const Settings = ({ refresh }: { refresh: () => Promise<void> }) => {
  const router = useRouter();
  const settings = useCompanionSettings(refresh);
  const colorScheme = useColorScheme() ?? "light";
  const theme = gloupsThemes[colorScheme];
  const cardTheme = gloupsCardThemes[colorScheme];

  return (
    <CompanionScreenFrame testID="settings-heading" title="Settings" withinTabs>
      <CompanionSettingsScreen settings={settings} />
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push("/apple-health")}
        style={[styles.exploreRow, { backgroundColor: cardTheme.background }]}
      >
        <View style={styles.rowCopy}>
          <Text style={[styles.label, { color: theme.ink }]}>Apple Health</Text>
          <Text style={[styles.sectionLabel, { color: theme.muted }]}>
            Manage imports and stored records
          </Text>
        </View>
        <CompanionIcon color={theme.muted} name="next" size={17} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push("/companion-sharing")}
        style={[styles.exploreRow, { backgroundColor: cardTheme.background }]}
      >
        <View style={styles.rowCopy}>
          <Text style={[styles.label, { color: theme.ink }]}>
            Companion data sharing
          </Text>
          <Text style={[styles.sectionLabel, { color: theme.muted }]}>
            Choose which records the companion can use
          </Text>
        </View>
        <CompanionIcon color={theme.muted} name="next" size={17} />
      </Pressable>
      <View style={styles.explore}>
        <Text style={[styles.sectionLabel, { color: theme.muted }]}>
          Explore
        </Text>
        <Pressable
          accessibilityLabel="Explore a fictional companion day"
          accessibilityRole="button"
          onPress={() => router.push("/companion-example")}
          style={({ pressed }) => [
            styles.exploreRow,
            {
              backgroundColor: pressed
                ? theme.accentSurface
                : cardTheme.background,
            },
          ]}
        >
          <View
            style={[
              styles.tile,
              colorScheme === "dark" && {
                backgroundColor: theme.accentSurface,
              },
            ]}
          >
            <CompanionIcon color={theme.ink} name="note" size={21} />
          </View>
          <View style={styles.rowCopy}>
            <Text style={[styles.label, { color: theme.ink }]}>
              Example companion day
            </Text>
            <Text style={[styles.sectionLabel, { color: theme.muted }]}>
              Fictional information, separate from your day
            </Text>
          </View>
          <CompanionIcon color={theme.muted} name="next" size={17} />
        </Pressable>
      </View>
    </CompanionScreenFrame>
  );
};

export const CompanionSettingsRoute = () => {
  const { state, refresh } = useAccount();

  return state.status === "authenticated" ? (
    <Settings refresh={refresh} />
  ) : (
    <AccountStatusScreen />
  );
};
