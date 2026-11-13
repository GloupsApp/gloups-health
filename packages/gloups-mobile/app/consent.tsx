import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Linking, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { forgetEverything } from "@/api/forget";
import { Button } from "@/components/Button";
import { PRIVACY_URL } from "@/lib/links";
import { CONSENT_VERSION, recordHealthConsent } from "@/privacy/consent";
import { useMeStore } from "@/store/me";
import { useTheme } from "@/theme/useTheme";

const POINTS = ["storage", "ai", "neverSold", "withdraw"] as const;

/** Comes before any health data is saved: GDPR asks for explicit consent to it. */
export default function ConsentScreen() {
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
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("account.consent.refuse.erase"),
          style: "destructive",
          onPress: () =>
            void forgetEverything().catch(() =>
              Alert.alert(
                t("account.consent.eraseFailed.title"),
                t("account.consent.eraseFailed.body")
              )
            ),
        },
      ]
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          gap: theme.space.md,
          paddingTop: insets.top + 28,
          paddingBottom: theme.space.lg,
          paddingHorizontal: theme.space.screen,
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
          paddingHorizontal: 20,
          paddingBottom: insets.bottom + theme.space.md,
        }}
      >
        <Button
          label={t("account.consent.accept")}
          loading={saving}
          haptic
          onPress={() => void accept()}
        />
        <Button
          label={t("account.consent.privacy")}
          variant="ghost"
          onPress={() => void Linking.openURL(PRIVACY_URL)}
        />
        <Button
          label={t("account.consent.decline")}
          variant="ghost"
          onPress={refuse}
        />
      </View>
    </View>
  );
}
