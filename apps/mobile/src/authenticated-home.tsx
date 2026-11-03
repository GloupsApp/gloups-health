import type { AccountView } from "@gloups/contracts";
import { Button, colors, Column, gloupsThemes, Host } from "@gloups/ui";
import { useRouter } from "expo-router";
import { StyleSheet, Text, View } from "react-native";

import { AccountMethods } from "./account-methods";
import { buttonLabel } from "./button-label";
import type { DaySelection } from "./day-selection";
import { TodayScreen } from "./today-screen";

const styles = StyleSheet.create({
  action: { alignSelf: "stretch", width: "100%" as const },
  button: { paddingVertical: 14, width: "100%" as const },
  content: { gap: 20 },
  heading: { color: colors.text, fontSize: 28, fontWeight: "600" },
});

export type HomeDestination = "today" | "account";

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

  return (
    <View style={styles.content}>
      {destination === "today" ? (
        <TodayScreen onSelect={onSelect} selection={selection} />
      ) : (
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
            {...buttonLabel(
              destination === "today" ? "Your account" : "Back to Today"
            )}
            onPress={() =>
              onDestination(destination === "today" ? "account" : "today")
            }
            style={styles.button}
            variant="outlined"
          />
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
