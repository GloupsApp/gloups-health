import { Stack, useSegments } from "expo-router";
import type { ErrorBoundaryProps } from "expo-router";
import { useEffect } from "react";
import { Button, StyleSheet, Text, View } from "react-native";

import { AccountProvider, useAccount } from "../account-context";
import { captureRenderError } from "../crash-reporting";
import { captureProductScreen } from "../posthog";
import { productScreenForSegments } from "../product-screen";
import { flushTelemetry, startTelemetry, telemetry } from "../telemetry";

const styles = StyleSheet.create({
  error: { flex: 1, justifyContent: "center", padding: 28 },
});

export const ErrorBoundary = ({ error, retry }: ErrorBoundaryProps) => {
  useEffect(() => {
    telemetry("js_error", "render_js", "error");
    captureRenderError(error);
    flushTelemetry();
  }, [error]);

  return (
    <View style={styles.error}>
      <Text>Gloups could not display this screen. Please try again.</Text>
      <Button title="Try again" onPress={retry} />
    </View>
  );
};

const RootStack = () => {
  const { state } = useAccount();
  const segments = useSegments();
  const screen = productScreenForSegments(segments);

  useEffect(startTelemetry, []);

  useEffect(() => {
    if (screen) {
      captureProductScreen(screen);
    }
  }, [screen]);

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="verified" />
      <Stack.Screen name="reset-password" />
      <Stack.Screen name="auth-complete/[attempt]" />
      <Stack.Protected guard={state.status !== "signed-out"}>
        <Stack.Screen name="(companion)" />
      </Stack.Protected>
      <Stack.Screen name="companion-example" />
    </Stack>
  );
};

const RootLayout = () => (
  <AccountProvider>
    <RootStack />
  </AccountProvider>
);

export default RootLayout;
