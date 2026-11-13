import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Linking, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { forgetEverything } from "@/api/forget";
import { Button } from "@/components/button";
import { PRIVACY_URL } from "@/lib/links";
import { CONSENT_VERSION, recordHealthConsent } from "@/privacy/consent";
import { useMeStore } from "@/store/me";
import { useTheme } from "@/theme/use-theme";

const POINTS = ["storage", "ai", "neverSold", "withdraw"] as const;

/** Comes before any health data is saved: GDPR asks for explicit consent to it. */
const ConsentScreen = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const hasProfile = useMeStore((state) => state.profile !== null);
  const [saving, setSaving] = useState(false);

  const accept = async () => {
    setSaving(true);

    try {
      await recordHealthConsent();
      useMeStore.setState({ healthConsentVersion: CONSENT_VERSION });
      router.replace(hasProfile ? "/(tabs)" : "/onboarding");
    } catch {
      setSaving(false);
      Alert.alert(
        t("account.consent.saveFailed.title"),
        t("account.consent.saveFailed.body")
      );
    }
  };

  const refuse = () => {
    if (!hasProfile) {
      router.replace("/welcome");

      return;
    }

    Alert.alert(
      t("account.consent.refuse.title"),
      t("account.consent.refuse.body"),
      [
        { style: "cancel", text: t("common.cancel") },
        {
          onPress: () => {
            void forgetEverything().catch(() =>
              Alert.alert(
                t("account.consent.eraseFailed.title"),
                t("account.consent.eraseFailed.body")
              )
            );
          },
          style: "destructive",
          text: t("account.consent.refuse.erase"),
        },
      ]
    );
  };

  return (
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          gap: theme.space.md,
          paddingBottom: theme.space.lg,
          paddingHorizontal: theme.space.screen,
          paddingTop: insets.top + 28,
        }}
      >
        <Text
          accessibilityRole="header"
          style={[theme.text.title, { color: theme.color.ink }]}
        >
          {t("account.consent.title")}
        </Text>
        <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
          {t("account.consent.intro")}
        </Text>
        <View style={{ gap: theme.space.sm }}>
          {POINTS.map((point) => (
            <Text
              key={point}
              style={[theme.text.body, { color: theme.color.ink }]}
            >
              {`•  ${t(`account.consent.points.${point}`)}`}
            </Text>
          ))}
        </View>
      </ScrollView>

      <View
        style={{
          gap: theme.space.xs,
          paddingBottom: insets.bottom + theme.space.md,
          paddingHorizontal: 20,
        }}
      >
        <Button
          label={t("account.consent.accept")}
          loading={saving}
          haptic
          onPress={() => {
            void accept();
          }}
        />
        <Button
          label={t("account.consent.privacy")}
          variant="ghost"
          onPress={() => {
            void Linking.openURL(PRIVACY_URL);
          }}
        />
        <Button
          label={t("account.consent.decline")}
          variant="ghost"
          onPress={refuse}
        />
      </View>
    </View>
  );
};

export default ConsentScreen;
