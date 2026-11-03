import { Button, colors, gloupsThemes, Host } from "@gloups/ui";
import * as Linking from "expo-linking";
import {
  useFocusEffect,
  useLocalSearchParams,
  usePathname,
  useRouter,
} from "expo-router";
import { useCallback, useEffect, useState } from "react";
import type { PropsWithChildren } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { useAccount } from "./account-context";
import { AuthScreen } from "./auth-screen";
import { buttonLabel } from "./button-label";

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

const AuthFrame = ({ children }: PropsWithChildren) => (
  <KeyboardAvoidingView
    behavior={Platform.OS === "ios" ? "padding" : undefined}
    style={styles.root}
  >
    <ScrollView
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  </KeyboardAvoidingView>
);

export const AccountStatusScreen = ({
  checkingCallback = false,
}: {
  checkingCallback?: boolean;
}) => {
  const { state, refresh, leave } = useAccount();

  return (
    <AuthFrame>
      {(checkingCallback || state.status === "loading") && (
        <View style={styles.content}>
          <ActivityIndicator accessibilityLabel="Checking your account" />
          <Text accessibilityLiveRegion="polite">Loading your day.</Text>
        </View>
      )}
      {!checkingCallback && state.status === "unavailable" && (
        <View style={styles.content}>
          <Text>
            We could not check your account. Check your connection and try
            again.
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
      )}
    </AuthFrame>
  );
};

export const AuthRouteScreen = () => {
  const { state, refresh } = useAccount();
  const [authRevision, setAuthRevision] = useState(0);
  const [checkedCallback, setCheckedCallback] = useState<string>();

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
  const isCallback = pathname !== "/";
  const resetToken = pathname === "/reset-password" ? (token ?? null) : null;
  const authKey = `${pathname}-${resetToken ?? "credentials"}-${error ?? ""}-${authRevision}`;
  const checkingCallback = isCallback && checkedCallback !== authKey;
  const signedIn = !checkingCallback && state.status === "authenticated";
  let linkMessage = "";

  if (pathname === "/verified") {
    linkMessage =
      error === undefined
        ? "Email verified. You can sign in now."
        : "This verification link is invalid or has expired. Request a new link.";
  } else if (pathname === "/reset-password" && error !== undefined) {
    linkMessage = "This reset link has expired. Request a new link.";
  }

  useFocusEffect(
    useCallback(() => {
      if (!checkingCallback) {
        return;
      }

      let focused = true;

      void refresh().then(() => {
        if (focused) {
          setCheckedCallback(authKey);
        }

        return null;
      });

      return () => {
        focused = false;
      };
    }, [authKey, checkingCallback, refresh])
  );

  useFocusEffect(
    useCallback(() => {
      if (signedIn) {
        if (isCallback && router.canDismiss()) {
          router.dismissAll();
        } else {
          router.replace("/today");
        }
      }
    }, [isCallback, router, signedIn])
  );

  if (signedIn) {
    return null;
  }

  if (checkingCallback || state.status !== "signed-out") {
    return <AccountStatusScreen checkingCallback={checkingCallback} />;
  }

  return (
    <AuthFrame>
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
      <AuthScreen key={authKey} onSignedIn={refresh} resetToken={resetToken} />
    </AuthFrame>
  );
};
