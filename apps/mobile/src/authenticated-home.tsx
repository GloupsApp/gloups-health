import type { AccountView } from "@gloups/contracts";
import {
  Button,
  gloupsCardThemes,
  gloupsColors,
  gloupsThemes,
  Host,
} from "@gloups/ui";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useRef } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from "react-native";
import type { ScrollViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AccountMethods } from "./account-methods";
import { buttonLabel } from "./button-label";
import { CompanionActionLabel } from "./companion-action-label";
import { CompanionIcon } from "./companion-icon";
import { CompanionSettingsScreen } from "./companion-settings-screen";
import type { DaySelection } from "./day-selection";
import { TodayScreen } from "./today-screen";
import { useCompanionSettings } from "./use-companion-settings";

const styles = StyleSheet.create({
  accountDetails: { gap: 6 },
  accountGroup: { borderRadius: 20, gap: 20, padding: 20 },
  accountMethods: { backgroundColor: gloupsColors.paperWhite },
  action: { alignSelf: "stretch", width: "100%" as const },
  button: { width: "100%" as const },
  content: { gap: 20, paddingBottom: 28, paddingHorizontal: 20 },
  detail: { fontSize: 15, lineHeight: 22 },
  explore: { gap: 12, marginTop: 28 },
  exploreRow: {
    alignItems: "center",
    borderRadius: 20,
    flexDirection: "row",
    gap: 12,
    minHeight: 76,
    padding: 16,
  },
  header: {
    alignItems: "center",
    flexDirection: "row",
    gap: 16,
    justifyContent: "space-between",
    marginBottom: -8,
  },
  heading: { flex: 1, fontSize: 32, fontWeight: "700", letterSpacing: -0.8 },
  iconButton: {
    alignItems: "center",
    borderRadius: 24,
    height: 48,
    justifyContent: "center",
    width: 48,
  },
  label: { fontSize: 15, fontWeight: "600", lineHeight: 22 },
  navigation: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 20,
    justifyContent: "center",
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  root: { flex: 1 },
  rowCopy: { flex: 1, gap: 3 },
  sectionLabel: { fontSize: 13, fontWeight: "500" },
  signOut: { marginTop: 8 },
  signOutButton: { borderRadius: 18 },
  tab: {
    alignItems: "center",
    borderRadius: 18,
    flex: 1,
    gap: 5,
    maxWidth: 160,
    minHeight: 56,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  tabLabel: { fontSize: 12, fontWeight: "600" },
  tile: {
    alignItems: "center",
    backgroundColor: gloupsColors.paperWarm,
    borderRadius: 12,
    height: 40,
    justifyContent: "center",
    width: 40,
  },
});

export type HomeDestination = "today" | "account" | "settings";

const signOutLabel = "Sign out";

const headings = {
  account: "Your account",
  settings: "Settings",
  today: "Today",
} satisfies Record<HomeDestination, string>;

export const AuthenticatedHome = ({
  account,
  onLeave,
  onRefresh,
  onSelect,
  selection,
  destination,
  onDestination,
  methodMessage,
  onMethodMessage,
}: {
  account: AccountView;
  onLeave: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onSelect: (selection: DaySelection) => void;
  selection: DaySelection;
  destination: HomeDestination;
  onDestination: (destination: HomeDestination) => void;
  methodMessage: string;
  onMethodMessage: (message: string) => void;
}) => {
  const router = useRouter();
  const settings = useCompanionSettings(onRefresh);
  const scrollView = useRef<ScrollViewInstance>(null);
  const insets = useSafeAreaInsets();
  const colorScheme = useColorScheme() ?? "light";
  const theme = gloupsThemes[colorScheme];
  const cardTheme = gloupsCardThemes[colorScheme];

  const navigate = (next: HomeDestination) => {
    if (next === "settings") {
      void settings.reload();
    }

    onDestination(next);
    scrollView.current?.scrollTo({ animated: false, y: 0 });
  };

  let content;

  switch (destination) {
    case "today": {
      content = (
        <TodayScreen
          onAuthenticationRequired={onRefresh}
          onSelect={onSelect}
          selection={selection}
        />
      );
      break;
    }

    case "account": {
      content = (
        <>
          <View
            style={[
              styles.accountGroup,
              { backgroundColor: cardTheme.background },
            ]}
          >
            <View style={styles.accountDetails}>
              <Text style={[styles.sectionLabel, { color: theme.muted }]}>
                Email
              </Text>
              <Text
                style={[styles.detail, { color: theme.ink }]}
                testID="account-email"
              >
                {account.user.email}
              </Text>
              <Text style={[styles.detail, { color: theme.muted }]}>
                Your email is verified.
              </Text>
            </View>
            {account.user.name !== "" && (
              <View style={styles.accountDetails}>
                <Text style={[styles.sectionLabel, { color: theme.muted }]}>
                  Name
                </Text>
                <Text style={[styles.detail, { color: theme.ink }]}>
                  {account.user.name}
                </Text>
              </View>
            )}
          </View>
          <View style={[styles.accountGroup, styles.accountMethods]}>
            <AccountMethods
              message={methodMessage}
              onChanged={onRefresh}
              onMessage={onMethodMessage}
            />
          </View>
          <Host
            colorScheme={colorScheme}
            ignoreSafeArea="all"
            matchContents={{ vertical: true }}
            seedColor={theme.accent}
            style={[styles.action, styles.signOut]}
          >
            <Button
              {...buttonLabel(signOutLabel)}
              onPress={() => {
                void onLeave();
              }}
              style={{
                ...styles.button,
                ...styles.signOutButton,
                backgroundColor: theme.accentSurface,
              }}
              variant="outlined"
            >
              <CompanionActionLabel color={theme.ink}>
                {signOutLabel}
              </CompanionActionLabel>
            </Button>
          </Host>
        </>
      );
      break;
    }

    case "settings": {
      content = (
        <>
          <CompanionSettingsScreen settings={settings} />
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
        </>
      );
      break;
    }

    default: {
      const exhaustive: never = destination;

      return exhaustive;
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={[styles.root, { backgroundColor: theme.surface }]}
      testID={destination === "account" ? "account-screen" : undefined}
    >
      <StatusBar
        barStyle={colorScheme === "dark" ? "light-content" : "dark-content"}
      />
      <LinearGradient
        colors={
          colorScheme === "light"
            ? [`${gloupsColors.heroSky}80`, `${theme.surface}00`]
            : [`${gloupsColors.heroSky}0a`, `${theme.surface}00`]
        }
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
      />
      <ScrollView
        ref={scrollView}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 16 },
        ]}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <Text
            accessibilityRole="header"
            style={[styles.heading, { color: theme.ink }]}
            testID={destination === "today" ? "today-heading" : undefined}
          >
            {headings[destination]}
          </Text>
          {destination !== "account" && (
            <Pressable
              accessibilityLabel="Your account"
              accessibilityRole="button"
              onPress={() => navigate("account")}
              style={({ pressed }) => [
                styles.iconButton,
                {
                  backgroundColor: theme.accentSurface,
                  opacity: pressed ? 0.6 : 1,
                },
              ]}
            >
              <CompanionIcon color={theme.ink} name="account" />
            </Pressable>
          )}
        </View>
        {content}
      </ScrollView>
      <View
        style={[
          styles.navigation,
          {
            backgroundColor: cardTheme.background,
            borderTopColor: theme.border,
            paddingBottom: Math.max(insets.bottom, 12),
          },
        ]}
      >
        <Pressable
          accessibilityLabel={
            destination === "today" ? "Today" : "Back to Today"
          }
          accessibilityRole="tab"
          accessibilityState={{ selected: destination === "today" }}
          onPress={() => navigate("today")}
          style={({ pressed }) => [
            styles.tab,
            {
              backgroundColor:
                destination === "today" || pressed
                  ? theme.accentSurface
                  : "transparent",
            },
          ]}
          testID="home-today-tab"
        >
          <CompanionIcon
            color={destination === "today" ? theme.ink : theme.muted}
            name="checkIn"
          />
          <Text
            style={[
              styles.tabLabel,
              { color: destination === "today" ? theme.ink : theme.muted },
            ]}
          >
            Today
          </Text>
        </Pressable>
        <Pressable
          accessibilityLabel="Settings"
          accessibilityRole="tab"
          accessibilityState={{ selected: destination !== "today" }}
          onPress={() => navigate("settings")}
          style={({ pressed }) => [
            styles.tab,
            {
              backgroundColor:
                destination !== "today" || pressed
                  ? theme.accentSurface
                  : "transparent",
            },
          ]}
          testID="home-settings-tab"
        >
          <CompanionIcon
            color={destination === "today" ? theme.muted : theme.ink}
            name="settings"
          />
          <Text
            style={[
              styles.tabLabel,
              { color: destination === "today" ? theme.muted : theme.ink },
            ]}
          >
            Settings
          </Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
};
