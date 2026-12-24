// First, so every screen and store below starts in the right language.
import "@/i18n";
import {
  Baloo2_700Bold,
  Baloo2_800ExtraBold,
  useFonts,
} from "@expo-google-fonts/baloo-2";
import * as Notifications from "expo-notifications";
import { router, Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { useEffect } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { whenSignedOut } from "@/api/client";
import { clearLocalAccountData } from "@/api/forget";
import { initPurchases } from "@/billing/purchases";
import { ToastHost } from "@/components/toast";
import { REMINDER_ROUTES } from "@/notify/reminders";
import { removeCameraPhotos } from "@/queue/store";
import { startCrashReporting } from "@/telemetry/crash-reporting";
import { useTelemetry } from "@/telemetry/use-telemetry";
import { useTheme } from "@/theme/use-theme";

startCrashReporting();

void SplashScreen.preventAutoHideAsync();

// Reminders nudge someone away from the app, so one arriving while it is open stays silent.
Notifications.setNotificationHandler({
  handleNotification: () =>
    Promise.resolve({
      shouldPlaySound: false,
      shouldSetBadge: false,
      shouldShowBanner: false,
      shouldShowList: false,
    }),
});

// A page sheet, not a formSheet with detents: react-native-screens lays a formSheet
// out blank once it holds more than a ScrollView and one header, which every detail does.
const DETAIL_SHEET = { presentation: "modal" as const };

const RootLayout = () => {
  const theme = useTheme();
  useTelemetry();

  const [fontsLoaded, fontError] = useFonts({
    Baloo2_700Bold,
    Baloo2_800ExtraBold,
  });

  // A font that fails to load falls back to the system font rather than holding the splash.
  const ready = fontsLoaded || fontError !== null;

  useEffect(() => {
    if (ready) {
      void SplashScreen.hideAsync();
    }
  }, [ready]);

  // Waits for the session itself: RevenueCat is configured under the server's id.
  useEffect(() => {
    void initPurchases();
  }, []);

  // What an earlier version kept, or an app closed half way through a photo.
  useEffect(() => {
    void removeCameraPhotos();
  }, []);

  // No session, or one the server ended: back to the welcome screen, with
  // nothing of the last account left in memory.
  useEffect(
    () =>
      whenSignedOut(() => {
        void clearLocalAccountData();
        router.replace("/welcome");
      }),
    []
  );

  // A tapped reminder opens where it points, whether it woke the app or found it running.
  useEffect(() => {
    if (!ready) {
      return;
    }

    let mounted = true;

    const open = (response: Notifications.NotificationResponse | null) => {
      const href = response?.notification.request.content.data?.href;
      // Only our own reminders carry an href, and only to a route they may open.
      const route = REMINDER_ROUTES.find((known) => known === href);

      if (route !== undefined) {
        router.push(route);
      }
    };

    const openLast = async () => {
      const response = await Notifications.getLastNotificationResponseAsync();

      if (mounted) {
        open(response);
      }
    };

    void openLast();

    const subscription =
      Notifications.addNotificationResponseReceivedListener(open);

    return () => {
      mounted = false;
      subscription.remove();
    };
  }, [ready]);

  // The root view shows behind every transition; in dark mode it must not flash light.
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(theme.color.background);
  }, [theme]);

  if (!ready) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <StatusBar style={theme.mode === "dark" ? "light" : "dark"} />
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: theme.color.background },
          headerShown: false,
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="log" options={{ presentation: "modal" }} />
        <Stack.Screen name="manual" options={{ presentation: "modal" }} />
        <Stack.Screen
          name="camera"
          options={{ animation: "fade", presentation: "fullScreenModal" }}
        />
        <Stack.Screen
          name="scanner"
          options={{ animation: "fade", presentation: "fullScreenModal" }}
        />
        <Stack.Screen name="session" options={{ presentation: "modal" }} />
        <Stack.Screen name="history" />
        <Stack.Screen name="product" options={DETAIL_SHEET} />
        <Stack.Screen name="courses" options={{ presentation: "modal" }} />
        <Stack.Screen name="products" options={{ presentation: "modal" }} />
        <Stack.Screen name="coach" options={{ presentation: "modal" }} />
        <Stack.Screen
          name="settings/health"
          options={{ presentation: "modal" }}
        />
        <Stack.Screen
          name="settings/favorites"
          options={{ presentation: "modal" }}
        />
        <Stack.Screen
          name="settings/offline"
          options={{ presentation: "modal" }}
        />
        <Stack.Screen
          name="settings/profile"
          options={{ presentation: "modal" }}
        />
        <Stack.Screen
          name="settings/kitchen"
          options={{ presentation: "modal" }}
        />
        <Stack.Screen
          name="settings/agents"
          options={{ presentation: "modal" }}
        />
        <Stack.Screen name="week" options={{ presentation: "modal" }} />
        <Stack.Screen name="batch/index" options={{ presentation: "modal" }} />
        <Stack.Screen name="batch/session" />
        <Stack.Screen name="paywall" options={{ presentation: "modal" }} />
        <Stack.Screen name="meal/[id]" options={DETAIL_SHEET} />
        <Stack.Screen name="day/[date]" options={DETAIL_SHEET} />
        <Stack.Screen
          name="photo/[id]"
          options={{ animation: "fade", presentation: "fullScreenModal" }}
        />
        <Stack.Screen name="macro/[key]" options={DETAIL_SHEET} />
        <Stack.Screen name="nutrient/[key]" options={DETAIL_SHEET} />
        <Stack.Screen name="activity" options={DETAIL_SHEET} />
        <Stack.Screen name="consent" options={{ animation: "fade" }} />
        <Stack.Screen name="weight" options={DETAIL_SHEET} />
        <Stack.Screen name="onboarding/index" options={{ animation: "fade" }} />
        <Stack.Screen name="welcome" options={{ animation: "fade" }} />
        <Stack.Screen name="sign-in" options={{ animation: "fade" }} />
      </Stack>
      <ToastHost />
    </SafeAreaProvider>
  );
};

export default RootLayout;
