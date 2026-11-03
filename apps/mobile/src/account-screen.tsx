import { Button, colors, gloupsThemes, Host } from "@gloups/ui";
import * as Linking from "expo-linking";
import { useLocalSearchParams, usePathname, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { AuthScreen } from "./auth-screen";
import { AuthenticatedHome } from "./authenticated-home";
import type { HomeDestination } from "./authenticated-home";
import { buttonLabel } from "./button-label";
import { localDay } from "./day-selection";
import { useAccount } from "./use-account";

const styles = StyleSheet.create({
  action: { alignSelf: "stretch", width: "100%" },
  button: { paddingVertical: 14, width: "100%" as const },
  container: {
    flexGrow: 1,
    gap: 20,
    justifyContent: "center",
    padding: 28,
    paddingBottom: 48,
    paddingTop: 72,
  },
  content: { gap: 20 },
  root: { backgroundColor: colors.background, flex: 1 },
});

export const AccountScreen = () => {
  const { state, refresh, leave } = useAccount();
  const [authRevision, setAuthRevision] = useState(0);
  const [selection, setSelection] = useState(localDay);
  const [destination, setDestination] = useState<HomeDestination>("today");
  const [methodMessage, setMethodMessage] = useState("");

  useEffect(() => {
    const subscription = Linking.addEventListener("url", ({ url }) => {
      const link = new URL(url);

      if (
        link.protocol === "gloups-health:" &&
        ["reset-password", "verified"].includes(link.hostname)
      ) {
        setAuthRevision((value) => value + 1);
      }
    });

    return () => subscription.remove();
  }, []);

  const { error, token } = useLocalSearchParams<{
    error?: string;
    token?: string;
  }>();

  const pathname = usePathname();
  const router = useRouter();
  const resetToken = pathname === "/reset-password" ? (token ?? null) : null;
  let linkMessage = "";

  if (pathname === "/verified") {
    linkMessage =
      error === undefined
        ? "Email verified. You can sign in now."
        : "This verification link is invalid or has expired. Request a new link.";
  } else if (pathname === "/reset-password" && error !== undefined) {
    linkMessage = "This reset link has expired. Request a new link.";
  }

  let content;

  if (state.status === "loading") {
    content = (
      <View style={styles.content}>
        <ActivityIndicator accessibilityLabel="Checking your account" />
        <Text accessibilityLiveRegion="polite">Loading your day.</Text>
      </View>
    );
  } else if (state.status === "authenticated") {
    content = (
      <AuthenticatedHome
        key={state.data.account.id}
        account={state.data}
        destination={destination}
        methodMessage={methodMessage}
        onDestination={setDestination}
        onLeave={async () => {
          setSelection(localDay());
          setDestination("today");
          setMethodMessage("");
          await leave();
        }}
        onMethodMessage={setMethodMessage}
        onRefresh={refresh}
        onSelect={setSelection}
        selection={selection}
      />
    );
  } else if (state.status === "unavailable") {
    content = (
      <View style={styles.content}>
        <Text>
          We could not check your account. Check your connection and try again.
        </Text>
        <Host
          colorScheme="light"
          ignoreSafeArea="all"
          matchContents={{ vertical: true }}
          seedColor={gloupsThemes.light.accent}
          style={styles.action}
        >
          <Button
            {...buttonLabel("Try again")}
            onPress={() => {
              void refresh();
            }}
            style={styles.button}
          />
        </Host>
        <Host
          colorScheme="light"
          ignoreSafeArea="all"
          matchContents={{ vertical: true }}
          seedColor={gloupsThemes.light.accent}
          style={styles.action}
        >
          <Button
            {...buttonLabel("Sign out on this device")}
            onPress={() => {
              void leave();
            }}
            style={styles.button}
            variant="text"
          />
        </Host>
      </View>
    );
  } else {
    content = (
      <>
        {state.remoteSignOutUnconfirmed && (
          <Text>
            You are signed out on this device. Server sign-out could not be
            confirmed.
          </Text>
        )}
        {linkMessage !== "" && (
          <Text accessibilityLiveRegion="polite" testID="auth-link-message">
            {linkMessage}
          </Text>
        )}
        <AuthScreen
          key={`${pathname}-${resetToken ?? "credentials"}-${error ?? ""}-${authRevision}`}
          onSignedIn={async () => {
            setSelection(localDay());
            setDestination("today");
            setMethodMessage("");
            await refresh();

            if (
              pathname !== "/" ||
              error !== undefined ||
              token !== undefined
            ) {
              router.replace("/");
            }
          }}
          resetToken={resetToken}
        />
      </>
    );
  }

  if (state.status === "authenticated") {
    return <View style={styles.root}>{content}</View>;
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={styles.root}
    >
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        {content}
      </ScrollView>
    </KeyboardAvoidingView>
  );
};
