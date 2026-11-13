import Constants from "expo-constants";
import * as FileSystem from "expo-file-system/legacy";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";

import { apiText } from "@/api/client";
import {
  ForgetError,
  forgetEverything,
  signOut,
  unsentMeals,
} from "@/api/forget";
import { readSession } from "@/api/session";
import { getPurchasesBridge } from "@/billing/purchases";
import { CoachButton } from "@/components/coach-button";
import { Icon } from "@/components/icon";
import type { IconName } from "@/components/icon";
import { Tap } from "@/components/tap";
import { healthStoreOffered } from "@/health/offered";
import { LANGUAGES, useLanguageStore } from "@/i18n";
import type { Language, LanguageChoice } from "@/i18n";
import { systemLanguage } from "@/i18n/language";
import { formatTime } from "@/lib/format";
import {
  CONTACT_EMAIL,
  PRIVACY_URL,
  TERMS_URL,
  openAppSettings,
  openLink,
  writeTo,
} from "@/lib/links";
import {
  remindersBlocked,
  remindersOn,
  setReminders,
} from "@/notify/reminders";
import { todayKey } from "@/store/day";
import { quotaLabel, useMeStore } from "@/store/me";
import { useTheme } from "@/theme/use-theme";

const STORE = Platform.OS === "android" ? "Google Play" : "App Store";

const VERSION = `Gloups ${Constants.expoConfig?.version ?? ""} (${
  Platform.OS === "ios"
    ? (Constants.expoConfig?.ios?.buildNumber ?? "")
    : (Constants.expoConfig?.android?.versionCode ?? "")
})`;

type Tint = "accent" | "inkSecondary";

const ENTRIES: {
  id: "profile" | "kitchen" | "favorites" | "offline" | "health" | "agents";
  href:
    | "/settings/profile"
    | "/settings/kitchen"
    | "/settings/favorites"
    | "/settings/offline"
    | "/settings/health"
    | "/settings/agents";
  icon: IconName;
  tint: Tint;
}[] = [
  { href: "/settings/profile", icon: "person", id: "profile", tint: "accent" },
  { href: "/settings/kitchen", icon: "pan", id: "kitchen", tint: "accent" },
  {
    href: "/settings/favorites",
    icon: "star",
    id: "favorites",
    tint: "accent",
  },
  {
    href: "/settings/offline",
    icon: "download",
    id: "offline",
    tint: "inkSecondary",
  },
  { href: "/settings/health", icon: "heart", id: "health", tint: "accent" },
  { href: "/settings/agents", icon: "sparkles", id: "agents", tint: "accent" },
];

/** Each language in its own words, so someone lost in the other one still finds theirs. */
const LANGUAGE_NAME: Record<Language, string> = {
  en: "English",
  fr: "Français",
};

/** When the two reminders go off, on the phone's clock. */
const SHOPPING_AT = new Date(2000, 0, 1, 17, 40);
const NOTHING_AT = new Date(2000, 0, 1, 20, 30);

/**
 * One line of an iOS grouped list: a white symbol on a coloured square, the
 * label, then a value or a control. The hairline starts at the label.
 */
const Row = ({
  icon,
  tint,
  label,
  detail,
  hint,
  value,
  last = false,
  disabled = false,
  busy = false,
  onPress,
  children,
}: {
  icon?: IconName;
  tint?: string;
  label: string;
  /** A second line under the label. */
  detail?: string;
  /** What VoiceOver adds about where the row leads. */
  hint?: string;
  value?: string;
  last?: boolean;
  disabled?: boolean;
  busy?: boolean;
  onPress?: () => void;
  children?: ReactNode;
}) => {
  const theme = useTheme();

  const content = (
    <>
      {icon === undefined || tint === undefined ? (
        <View style={{ width: 30 }} />
      ) : (
        <View
          style={{
            alignItems: "center",
            backgroundColor: tint,
            borderCurve: "continuous",
            borderRadius: 7,
            height: 30,
            justifyContent: "center",
            width: 30,
          }}
        >
          <Icon
            name={icon}
            size={17}
            weight="semibold"
            color={theme.color.onPrimary}
            fill={theme.color.onPrimary}
          />
        </View>
      )}
      <View
        style={{
          alignItems: "center",
          alignSelf: "stretch",
          borderBottomColor: theme.color.line,
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
          flex: 1,
          flexDirection: "row",
          gap: theme.space.sm,
          minHeight: detail === undefined ? 52 : 60,
          paddingRight: theme.space.lg,
          paddingVertical: detail === undefined ? 0 : 8,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text style={[theme.text.body, { color: theme.color.ink }]}>
            {label}
          </Text>
          {detail !== undefined && (
            <Text
              style={[theme.text.caption, { color: theme.color.inkSecondary }]}
            >
              {detail}
            </Text>
          )}
        </View>
        {value !== undefined && (
          <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
            {value}
          </Text>
        )}
        {children}
      </View>
    </>
  );

  const style = {
    alignItems: "center",
    flexDirection: "row",
    gap: theme.space.md,
    paddingLeft: theme.space.lg,
  } as const;

  if (onPress === undefined) {
    return (
      <View accessible={children === undefined} style={style}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={[label, detail, value]
        .filter((part) => part !== undefined)
        .join(", ")}
      accessibilityHint={hint}
      accessibilityState={{ busy, disabled }}
      style={({ pressed }) => [
        style,
        pressed && { backgroundColor: theme.color.surface },
        disabled && !busy && { opacity: 0.4 },
      ]}
    >
      {content}
    </Pressable>
  );
};

/** Everything that is not the journal: the profile, the subscription, what Santé reads. */
const SettingsScreen = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const tier = useMeStore((state) => state.tier);
  const analyses = useMeStore((state) => state.analyses);
  const [remindersEnabled, setRemindersEnabled] = useState(false);
  const languageChoice = useLanguageStore((state) => state.choice);
  const setLanguageChoice = useLanguageStore((state) => state.setChoice);

  const [busy, setBusy] = useState<"export" | "sign-out" | "restore" | null>(
    null
  );

  const [email, setEmail] = useState("");

  // Android has no health store to connect, so its entry is not there at all.
  const entries = ENTRIES.filter(
    (entry) => entry.id !== "health" || healthStoreOffered()
  );

  useEffect(() => {
    void useMeStore.getState().load();
    void remindersOn().then(setRemindersEnabled);
    void readSession()
      .then((session) => setEmail(session?.email ?? ""))
      .catch(() => null);
  }, []);

  const toggleReminders = async (next: boolean) => {
    const on = await setReminders(next);
    setRemindersEnabled(on);

    if (next && !on && (await remindersBlocked())) {
      Alert.alert(
        t("home.settings.notificationsOff.title"),
        t("home.settings.notificationsOff.message"),
        [
          { style: "cancel", text: t("common.later") },
          {
            onPress: openAppSettings,
            text: t("common.openSettings"),
          },
        ]
      );
    }
  };

  const languageName = (choice: LanguageChoice) =>
    choice === "system"
      ? t("home.settings.language.systemWith", {
          language: LANGUAGE_NAME[systemLanguage()],
        })
      : LANGUAGE_NAME[choice];

  const chooseLanguage = () => {
    const choices: LanguageChoice[] = ["system", ...LANGUAGES];
    Alert.alert(t("home.settings.language.label"), undefined, [
      ...choices.map((choice) => ({
        onPress: () => setLanguageChoice(choice),
        text: languageName(choice),
      })),
      { style: "cancel" as const, text: t("common.cancel") },
    ]);
  };

  // A paid person manages the subscription where the store keeps it; the
  // paywall says where when the store gives no link.
  const subscription = async () => {
    if (tier !== "paid") {
      router.push({ params: { reason: "settings" }, pathname: "/paywall" });

      return;
    }

    const url = (await getPurchasesBridge()?.managementUrl()) ?? null;

    if (url === null) {
      router.push({ params: { reason: "settings" }, pathname: "/paywall" });
    } else {
      openLink(url, () =>
        router.push({ params: { reason: "settings" }, pathname: "/paywall" })
      );
    }
  };

  const exportData = async () => {
    setBusy("export");

    try {
      const uri = `${FileSystem.cacheDirectory}gloups-${todayKey()}.json`;
      await FileSystem.writeAsStringAsync(uri, await apiText("/me/export"));
      await Share.share({ url: uri });
    } catch {
      Alert.alert(
        t("home.settings.exportFailed.title"),
        t("home.settings.exportFailed.message")
      );
    }

    // Every failure is caught above, so the button frees either way.
    setBusy(null);
  };

  // Signing out keeps the journal on the account. Only meals still waiting
  // for the network would be lost, so the question names them.
  const unsentMessage = (unsent: number) => {
    if (unsent === 0) {
      return t("home.settings.signOutAlert.keep");
    }

    if (unsent === 1) {
      return t("home.settings.signOutAlert.unsentOne");
    }

    return t("home.settings.signOutAlert.unsentMany", { count: unsent });
  };

  const leave = async () => {
    const unsent = await unsentMeals().catch(() => 0);
    Alert.alert(t("home.settings.signOutAlert.title"), unsentMessage(unsent), [
      { style: "cancel", text: t("common.cancel") },
      {
        onPress: () => {
          setBusy("sign-out");
          void signOut().finally(() => setBusy(null));
        },
        style: "destructive",
        text: t("home.settings.signOut.label"),
      },
    ]);
  };

  const restore = async () => {
    const purchases = getPurchasesBridge();

    if (!purchases) {
      Alert.alert(
        t("home.settings.links.restore"),
        t("home.settings.restoreAlert.unavailable")
      );

      return;
    }

    setBusy("restore");

    try {
      await purchases.restore();
      Alert.alert(
        t("home.settings.links.restore"),
        (await useMeStore.getState().waitForPaid())
          ? t("home.settings.restoreAlert.back")
          : t("home.settings.restoreAlert.none", { store: STORE })
      );
    } catch {
      Alert.alert(
        t("home.settings.links.restore"),
        Platform.OS === "android"
          ? t("home.settings.restoreAlert.unreachableGoogle")
          : t("home.settings.restoreAlert.unreachableApple")
      );
    }

    // Every failure is caught above, so the button frees either way.
    setBusy(null);
  };

  const forgetAll = async () => {
    try {
      await forgetEverything();
    } catch (error) {
      Alert.alert(
        t("home.settings.forget.failedTitle"),
        error instanceof ForgetError
          ? error.message
          : t("home.settings.forget.failed")
      );
    }
  };

  const forget = () => {
    Alert.alert(
      t("home.settings.forget.title"),
      t("home.settings.forget.message"),
      [
        { style: "cancel", text: t("common.cancel") },
        {
          onPress: () => {
            void forgetAll();
          },
          style: "destructive",
          text: t("home.settings.forget.confirm"),
        },
      ]
    );
  };

  const group = {
    backgroundColor: theme.color.card,
    borderCurve: "continuous",
    borderRadius: theme.radius.card,
    marginTop: 20,
    overflow: "hidden",
  } as const;

  const chevron = (
    <Icon
      name="chevron"
      size={14}
      weight="bold"
      color={theme.color.inkTertiary}
    />
  );

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: theme.color.background, flex: 1 }}
      contentContainerStyle={{
        paddingBottom: 32,
        paddingHorizontal: theme.space.screen,
      }}
    >
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: theme.space.sm,
        }}
      >
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          style={[theme.text.title, { color: theme.color.ink, flex: 1 }]}
        >
          {t("home.settings.title")}
        </Text>
        <CoachButton />
      </View>

      {/* Two reminders, no more: the one that can still be acted on, and the one about a day nobody wrote down. */}
      <View style={[group, { marginTop: 12 }]}>
        <Row
          icon="bell"
          tint={theme.color.accent}
          label={t("home.settings.reminders.label")}
        >
          <Switch
            style={{ alignSelf: "center" }}
            value={remindersEnabled}
            onValueChange={(next) => {
              void toggleReminders(next);
            }}
            accessibilityLabel={t("home.settings.reminders.label")}
            accessibilityHint={t("home.settings.reminders.hint", {
              nothing: formatTime(NOTHING_AT),
              shopping: formatTime(SHOPPING_AT),
            })}
            trackColor={{
              false: theme.color.track,
              true: theme.color.positive,
            }}
          />
        </Row>
        <Row
          label={t("home.settings.reminders.shopping")}
          value={formatTime(SHOPPING_AT)}
        />
        <Row
          label={t("home.settings.reminders.nothing")}
          value={formatTime(NOTHING_AT)}
          last
        />
      </View>

      <View style={group}>
        <Row
          icon="globe"
          tint={theme.color.inkSecondary}
          label={t("home.settings.language.label")}
          value={
            languageChoice === "system"
              ? t("home.settings.language.system")
              : LANGUAGE_NAME[languageChoice]
          }
          hint={t("home.settings.language.hint")}
          last
          onPress={chooseLanguage}
        >
          {chevron}
        </Row>
      </View>

      <View style={group}>
        {entries.map((entry, index) => (
          <Row
            key={entry.href}
            icon={entry.icon}
            tint={theme.color[entry.tint]}
            label={t(`home.settings.entries.${entry.id}.label`)}
            hint={t(`home.settings.entries.${entry.id}.hint`)}
            last={index === entries.length - 1}
            onPress={() => router.push(entry.href)}
          >
            {chevron}
          </Row>
        ))}
      </View>

      <View style={group}>
        <Row
          icon="crown"
          tint={theme.color.accent}
          label={
            tier === "paid"
              ? t("home.settings.subscription.manage")
              : t("home.settings.subscription.yours")
          }
          detail={
            tier === "paid"
              ? t("home.settings.subscription.paid")
              : (quotaLabel(analyses) ?? t("home.settings.subscription.free"))
          }
          last
          onPress={() => {
            void subscription();
          }}
        >
          <Icon
            name={tier === "paid" ? "external" : "chevron"}
            size={14}
            weight="bold"
            color={theme.color.inkTertiary}
          />
        </Row>
      </View>

      <View style={group}>
        <Row
          icon="share"
          tint={theme.color.inkSecondary}
          label={t("home.settings.export.label")}
          hint={t("home.settings.export.hint")}
          disabled={busy !== null}
          busy={busy === "export"}
          onPress={() => {
            void exportData();
          }}
        >
          {busy === "export" ? (
            <ActivityIndicator color={theme.color.inkTertiary} />
          ) : (
            chevron
          )}
        </Row>
        <Row
          icon="key"
          tint={theme.color.inkSecondary}
          label={t("home.settings.signOut.label")}
          detail={email === "" ? undefined : email}
          hint={t("home.settings.signOut.hint")}
          disabled={busy !== null}
          busy={busy === "sign-out"}
          last
          onPress={() => {
            void leave();
          }}
        >
          {busy === "sign-out" ? (
            <ActivityIndicator color={theme.color.inkTertiary} />
          ) : (
            chevron
          )}
        </Row>
      </View>
      <Text
        style={[
          theme.text.caption,
          {
            color: theme.color.inkSecondary,
            marginTop: 6,
            paddingHorizontal: theme.space.lg,
          },
        ]}
      >
        {t("home.settings.privacyNote")}
      </Text>

      {/* The button that makes the line above credible. */}
      <Pressable
        onPress={forget}
        accessibilityRole="button"
        style={({ pressed }) => [
          group,
          { alignItems: "center", justifyContent: "center", minHeight: 44 },
          pressed && { backgroundColor: theme.color.surface },
        ]}
      >
        <Text style={[theme.text.body, { color: theme.color.danger }]}>
          {t("home.settings.forgetAll")}
        </Text>
      </Pressable>

      <View style={{ alignItems: "center", marginTop: 20 }}>
        <View
          style={{
            columnGap: theme.space.lg,
            flexDirection: "row",
            flexWrap: "wrap",
            justifyContent: "center",
          }}
        >
          {[
            {
              handlePress: () => {
                writeTo(CONTACT_EMAIL, t("home.settings.links.contact"));
              },
              label: t("home.settings.links.contact"),
            },
            {
              handlePress: () => {
                openLink(PRIVACY_URL);
              },
              label: t("home.settings.links.privacy"),
            },
            {
              handlePress: () => {
                openLink(TERMS_URL);
              },
              label: t("home.settings.links.terms"),
            },
            {
              handlePress: () => {
                void restore();
              },
              label:
                busy === "restore"
                  ? t("home.settings.links.restoring")
                  : t("home.settings.links.restore"),
            },
          ].map((link) => (
            <Tap
              key={link.label}
              onPress={link.handlePress}
              accessibilityRole="link"
              style={{ justifyContent: "center", minHeight: 44 }}
            >
              <Text
                style={[
                  theme.text.caption,
                  {
                    color: theme.color.inkSecondary,
                    textDecorationLine: "underline",
                  },
                ]}
              >
                {link.label}
              </Text>
            </Tap>
          ))}
        </View>
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {VERSION}
        </Text>
      </View>
    </ScrollView>
  );
};

export default SettingsScreen;
