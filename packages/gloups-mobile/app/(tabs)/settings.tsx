import Constants from "expo-constants";
import * as FileSystem from "expo-file-system/legacy";
import { router } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Alert,
  Linking,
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
import { CoachButton } from "@/components/CoachButton";
import { Icon, type IconName } from "@/components/Icon";
import { Tap } from "@/components/Tap";
import { healthStoreOffered } from "@/health/offered";
import {
  LANGUAGES,
  useLanguageStore,
  type Language,
  type LanguageChoice,
} from "@/i18n";
import { systemLanguage } from "@/i18n/language";
import { formatTime } from "@/lib/format";
import { CONTACT_EMAIL, PRIVACY_URL, TERMS_URL } from "@/lib/links";
import {
  remindersBlocked,
  remindersOn,
  setReminders,
} from "@/notify/reminders";
import { todayKey } from "@/store/day";
import { quotaLabel, useMeStore } from "@/store/me";
import { useTheme } from "@/theme/useTheme";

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
  { id: "profile", href: "/settings/profile", icon: "person", tint: "accent" },
  { id: "kitchen", href: "/settings/kitchen", icon: "pan", tint: "accent" },
  {
    id: "favorites",
    href: "/settings/favorites",
    icon: "star",
    tint: "accent",
  },
  {
    id: "offline",
    href: "/settings/offline",
    icon: "download",
    tint: "inkSecondary",
  },
  { id: "health", href: "/settings/health", icon: "heart", tint: "accent" },
  { id: "agents", href: "/settings/agents", icon: "sparkles", tint: "accent" },
];

/** Each language in its own words, so someone lost in the other one still finds theirs. */
const LANGUAGE_NAME: Record<Language, string> = {
  en: "English",
  fr: "Français",
};

/** When the two reminders go off, on the phone's clock. */
const SHOPPING_AT = new Date(2000, 0, 1, 17, 40);
const NOTHING_AT = new Date(2000, 0, 1, 20, 30);

/** Everything that is not the journal: the profile, the subscription, what Santé reads. */
export default function SettingsScreen() {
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
      .catch(() => undefined);
  }, []);

  const toggleReminders = async (next: boolean) => {
    const on = await setReminders(next);
    setRemindersEnabled(on);
    if (next && !on && (await remindersBlocked())) {
      Alert.alert(
        t("home.settings.notificationsOff.title"),
        t("home.settings.notificationsOff.message"),
        [
          { text: t("common.later"), style: "cancel" },
          {
            text: t("common.openSettings"),
            onPress: () => void Linking.openSettings().catch(() => undefined),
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
        text: languageName(choice),
        onPress: () => setLanguageChoice(choice),
      })),
      { text: t("common.cancel"), style: "cancel" as const },
    ]);
  };

  // A paid person manages the subscription where the store keeps it; the
  // paywall says where when the store gives no link.
  const subscription = async () => {
    if (tier !== "paid") {
      router.push({ pathname: "/paywall", params: { reason: "settings" } });
      return;
    }
    const url = (await getPurchasesBridge()?.managementUrl()) ?? null;
    if (url !== null) void Linking.openURL(url);
    else router.push({ pathname: "/paywall", params: { reason: "settings" } });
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
    } finally {
      setBusy(null);
    }
  };

  // Signing out keeps the journal on the account. Only meals still waiting
  // for the network would be lost, so the question names them.
  const leave = async () => {
    const unsent = await unsentMeals().catch(() => 0);
    Alert.alert(
      t("home.settings.signOutAlert.title"),
      unsent === 0
        ? t("home.settings.signOutAlert.keep")
        : unsent === 1
          ? t("home.settings.signOutAlert.unsentOne")
          : t("home.settings.signOutAlert.unsentMany", { count: unsent }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("home.settings.signOut.label"),
          style: "destructive",
          onPress: () => {
            setBusy("sign-out");
            void signOut().finally(() => setBusy(null));
          },
        },
      ]
    );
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
    } finally {
      setBusy(null);
    }
  };

  const forget = () => {
    Alert.alert(
      t("home.settings.forget.title"),
      t("home.settings.forget.message"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("home.settings.forget.confirm"),
          style: "destructive",
          onPress: () =>
            void forgetEverything().catch((error: unknown) =>
              Alert.alert(
                t("home.settings.forget.failedTitle"),
                error instanceof ForgetError
                  ? error.message
                  : t("home.settings.forget.failed")
              )
            ),
        },
      ]
    );
  };

  const group = {
    marginTop: 20,
    backgroundColor: theme.color.card,
    borderRadius: theme.radius.card,
    borderCurve: "continuous",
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
      style={{ flex: 1, backgroundColor: theme.color.background }}
      contentContainerStyle={{
        paddingHorizontal: theme.space.screen,
        paddingBottom: 32,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: theme.space.sm,
        }}
      >
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          style={[theme.text.title, { flex: 1, color: theme.color.ink }]}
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
            onValueChange={(next) => void toggleReminders(next)}
            accessibilityLabel={t("home.settings.reminders.label")}
            accessibilityHint={t("home.settings.reminders.hint", {
              shopping: formatTime(SHOPPING_AT),
              nothing: formatTime(NOTHING_AT),
            })}
            trackColor={{
              true: theme.color.positive,
              false: theme.color.track,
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
          onPress={() => void subscription()}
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
          onPress={() => void exportData()}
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
          onPress={() => void leave()}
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
            marginTop: 6,
            paddingHorizontal: theme.space.lg,
            color: theme.color.inkSecondary,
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
          { minHeight: 44, alignItems: "center", justifyContent: "center" },
          pressed && { backgroundColor: theme.color.surface },
        ]}
      >
        <Text style={[theme.text.body, { color: theme.color.danger }]}>
          {t("home.settings.forgetAll")}
        </Text>
      </Pressable>

      <View style={{ marginTop: 20, alignItems: "center" }}>
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            justifyContent: "center",
            columnGap: theme.space.lg,
          }}
        >
          {[
            {
              label: t("home.settings.links.contact"),
              handlePress: () =>
                void Linking.openURL(`mailto:${CONTACT_EMAIL}`),
            },
            {
              label: t("home.settings.links.privacy"),
              handlePress: () => void Linking.openURL(PRIVACY_URL),
            },
            {
              label: t("home.settings.links.terms"),
              handlePress: () => void Linking.openURL(TERMS_URL),
            },
            {
              label:
                busy === "restore"
                  ? t("home.settings.links.restoring")
                  : t("home.settings.links.restore"),
              handlePress: () => void restore(),
            },
          ].map((link) => (
            <Tap
              key={link.label}
              onPress={link.handlePress}
              accessibilityRole="link"
              style={{ minHeight: 44, justifyContent: "center" }}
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
}

/**
 * One line of an iOS grouped list: a white symbol on a coloured square, the
 * label, then a value or a control. The hairline starts at the label.
 */
function Row({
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
}) {
  const theme = useTheme();
  const content = (
    <>
      {icon === undefined || tint === undefined ? (
        <View style={{ width: 30 }} />
      ) : (
        <View
          style={{
            width: 30,
            height: 30,
            borderRadius: 7,
            borderCurve: "continuous",
            backgroundColor: tint,
            alignItems: "center",
            justifyContent: "center",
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
          flex: 1,
          alignSelf: "stretch",
          minHeight: detail === undefined ? 52 : 60,
          paddingVertical: detail === undefined ? 0 : 8,
          paddingRight: theme.space.lg,
          flexDirection: "row",
          alignItems: "center",
          gap: theme.space.sm,
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
          borderBottomColor: theme.color.line,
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
    flexDirection: "row",
    alignItems: "center",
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
      accessibilityState={{ disabled, busy }}
      style={({ pressed }) => [
        style,
        pressed && { backgroundColor: theme.color.surface },
        disabled && !busy && { opacity: 0.4 },
      ]}
    >
      {content}
    </Pressable>
  );
}
