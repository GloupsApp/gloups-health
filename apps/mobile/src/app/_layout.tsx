import { Stack, useSegments } from "expo-router";
import type { ErrorBoundaryProps } from "expo-router";
import { useEffect } from "react";
import { Button, StyleSheet, Text, View } from "react-native";

import { captureRenderError } from "../crash-reporting";
import { captureProductScreen } from "../product-analytics";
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

const RootLayout = () => {
  const segments = useSegments();
  const screen = productScreenForSegments(segments);

  useEffect(startTelemetry, []);

  useEffect(() => {
    if (screen) {
      captureProductScreen(screen);
    }
  }, [screen]);

  return <Stack screenOptions={{ headerShown: false }} />;
};

export default RootLayout;
