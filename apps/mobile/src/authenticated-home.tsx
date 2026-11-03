import type { AccountView } from "@gloups/contracts";
import { Button, colors, Column, gloupsThemes, Host } from "@gloups/ui";
import { useRouter } from "expo-router";
import { StyleSheet, Text, View } from "react-native";

import { AccountMethods } from "./account-methods";
import { buttonLabel } from "./button-label";
import { CompanionSettingsScreen } from "./companion-settings-screen";
import type { DaySelection } from "./day-selection";
import { TodayScreen } from "./today-screen";
import { useCompanionSettings } from "./use-companion-settings";

const styles = StyleSheet.create({
  action: { alignSelf: "stretch", width: "100%" as const },
  button: { paddingVertical: 14, width: "100%" as const },
  content: { gap: 20 },
  heading: { color: colors.text, fontSize: 28, fontWeight: "600" },
});

export type HomeDestination = "today" | "account" | "settings";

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
  let content;

  switch (destination) {
    case "today": {
      content = (
        <>
          <TodayScreen
            onAuthenticationRequired={onRefresh}
            onSelect={onSelect}
            selection={selection}
          />
          {settings.state.kind === "ready" &&
            settings.state.settings.storage === null && (
              <Text>
                You can choose an optional focus and decide about health-record
                storage in Settings. Today and the fictional companion are
                available before setup.
              </Text>
            )}
        </>
      );
      break;
    }

    case "account": {
      content = (
        <>
          <Text accessibilityRole="header" style={styles.heading}>
            Your account
          </Text>
          {account.user.name !== "" && <Text>{account.user.name}</Text>}
          <Text testID="account-email">{account.user.email}</Text>
          <Text>Your email is verified.</Text>
          <AccountMethods
            message={methodMessage}
            onChanged={onRefresh}
            onMessage={onMethodMessage}
          />
        </>
      );
      break;
    }

    case "settings": {
      content = <CompanionSettingsScreen settings={settings} />;
      break;
    }

    default: {
      const exhaustive: never = destination;

      return exhaustive;
    }
  }

  return (
    <View style={styles.content}>
      {content}
      <Host
        colorScheme="light"
        ignoreSafeArea="all"
        matchContents={{ vertical: true }}
        seedColor={gloupsThemes.light.accent}
        style={styles.action}
      >
        <Column spacing={8} style={styles.action}>
          {destination !== "today" && (
            <Button
              {...buttonLabel("Back to Today")}
              onPress={() => onDestination("today")}
              style={styles.button}
              variant="outlined"
            />
          )}
          {destination !== "account" && (
            <Button
              {...buttonLabel("Your account")}
              onPress={() => onDestination("account")}
              style={styles.button}
              variant="outlined"
            />
          )}
          {destination !== "settings" && (
            <Button
              {...buttonLabel("Settings")}
              onPress={() => {
                void settings.reload();
                onDestination("settings");
              }}
              style={styles.button}
              variant="outlined"
            />
          )}
          <Button
            {...buttonLabel("Explore a fictional companion day")}
            onPress={() => router.push("/companion-example")}
            style={styles.button}
            variant="outlined"
          />
          <Button
            {...buttonLabel("Sign out")}
            onPress={() => {
              void onLeave();
            }}
            style={styles.button}
            variant="text"
          />
        </Column>
      </Host>
    </View>
  );
};
