import {
  Button,
  GloupsCard,
  gloupsColors,
  gloupsThemes,
  Host,
} from "@gloups/ui";
import { useRouter } from "expo-router";
import { StyleSheet, Text, useColorScheme, View } from "react-native";

import { useAccount } from "./account-context";
import { AccountMethods } from "./account-methods";
import { AccountStatusScreen } from "./auth-route-screen";
import { buttonLabel } from "./button-label";
import { CompanionActionLabel } from "./companion-action-label";
import {
  CompanionHeaderAction,
  CompanionScreenFrame,
} from "./companion-screen-frame";
import { useCompanionSession } from "./companion-session";

const styles = StyleSheet.create({
  accountDetails: { gap: 6 },
  accountGroup: { gap: 20, padding: 20 },
  accountMethods: { backgroundColor: gloupsColors.paperWhite },
  action: { alignSelf: "stretch", width: "100%" as const },
  button: { width: "100%" as const },
  detail: { fontSize: 15, lineHeight: 22 },
  sectionLabel: { fontSize: 13, fontWeight: "500" },
  signOut: { marginTop: 8 },
  signOutButton: { borderRadius: 18 },
});

const signOutLabel = "Sign out";

export const AccountScreen = () => {
  const { state, refresh, leave } = useAccount();
  const { methodMessage, setMethodMessage } = useCompanionSession();
  const router = useRouter();
  const colorScheme = useColorScheme() ?? "light";
  const theme = gloupsThemes[colorScheme];

  if (state.status !== "authenticated") {
    return <AccountStatusScreen />;
  }

  return (
    <CompanionScreenFrame
      leading={
        <CompanionHeaderAction
          icon="back"
          label="Back"
          onPress={() => {
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace("/today");
            }
          }}
        />
      }
      screenTestID="account-screen"
      title="Your account"
    >
      <GloupsCard style={styles.accountGroup}>
        <View style={styles.accountDetails}>
          <Text style={[styles.sectionLabel, { color: theme.muted }]}>
            Email
          </Text>
          <Text
            style={[styles.detail, { color: theme.ink }]}
            testID="account-email"
          >
            {state.data.user.email}
          </Text>
          <Text style={[styles.detail, { color: theme.muted }]}>
            Your email is verified.
          </Text>
        </View>
        {state.data.user.name !== "" && (
          <View style={styles.accountDetails}>
            <Text style={[styles.sectionLabel, { color: theme.muted }]}>
              Name
            </Text>
            <Text style={[styles.detail, { color: theme.ink }]}>
              {state.data.user.name}
            </Text>
          </View>
        )}
      </GloupsCard>
      <GloupsCard style={[styles.accountGroup, styles.accountMethods]}>
        <AccountMethods
          message={methodMessage}
          onChanged={refresh}
          onMessage={setMethodMessage}
        />
      </GloupsCard>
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
            void leave();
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
    </CompanionScreenFrame>
  );
};
