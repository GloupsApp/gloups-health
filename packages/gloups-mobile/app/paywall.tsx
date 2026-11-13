import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { getPurchasesBridge } from "@/billing/purchases";
import { BottomBar } from "@/components/BottomBar";
import { Button } from "@/components/Button";
import { Icon } from "@/components/Icon";
import { SheetHeader } from "@/components/SheetHeader";
import { Tap } from "@/components/Tap";
import { PRIVACY_URL, TERMS_URL } from "@/lib/links";
import { useMeStore } from "@/store/me";
import { useTheme } from "@/theme/useTheme";

const INCLUDED = ["photos", "coach"] as const;

const STORE = Platform.OS === "android" ? "Google Play" : "App Store";

type Reason = "quota" | "low" | "settings" | "coach";

export default function PaywallScreen() {
  const theme = useTheme();
  const { t } = useTranslation();
  const { reason: asked } = useLocalSearchParams<{ reason?: string }>();
  const reason: Reason =
    asked === "low" || asked === "settings" || asked === "coach"
      ? asked
      : "quota";
  // What brought the person here, said first; `closed` is for when nothing can be bought yet.
  const copy = {
    title: t(`account.paywall.reasons.${reason}.title`),
    body: t(`account.paywall.reasons.${reason}.body`),
    closed: t(`account.paywall.reasons.${reason}.closed`),
    stay: t(`account.paywall.reasons.${reason}.stay`),
  };
  const paid = useMeStore((state) => state.tier === "paid");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [price, setPrice] = useState<string | null>(null);
  const [manageUrl, setManageUrl] = useState<string | null>(null);

  const purchases = getPurchasesBridge();

  useEffect(() => {
    if (purchases === null) return;
    // The store's own figure, in the person's currency; nothing is shown until it says.
    void purchases.monthlyPrice().then(setPrice);
    void purchases.managementUrl().then(setManageUrl);
  }, [purchases]);

  const restore = async () => {
    if (!purchases) {
      setNote(t("account.paywall.notAvailable"));
      return;
    }

    setBusy(true);
    try {
      await purchases.restore();
      setNote(
        (await useMeStore.getState().waitForPaid())
          ? t("account.paywall.restored")
          : t("account.paywall.noneFound", { store: STORE })
      );
    } catch {
      setNote(
        Platform.OS === "android"
          ? t("account.paywall.unreachable.googlePlay")
          : t("account.paywall.unreachable.appStore")
      );
    } finally {
      setBusy(false);
    }
  };

  const buy = async () => {
    if (!purchases) {
      setNote(t("account.paywall.notAvailable"));
      return;
    }

    setBusy(true);
    try {
      const outcome = await purchases.purchaseMonthly();
      if (outcome.status === "purchased") {
        if (await useMeStore.getState().waitForPaid()) {
          router.back();
          return;
        }
        setNote(t("account.paywall.purchasePending"));
        return;
      }
      if (outcome.status === "cancelled") return;
      setNote(
        outcome.status === "unavailable"
          ? t("account.paywall.offerUnavailable")
          : t("account.paywall.purchaseFailed")
      );
    } finally {
      setBusy(false);
    }
  };

  const link = (label: string, onPress: () => void) => (
    <Tap
      onPress={onPress}
      accessibilityRole="link"
      style={{ minHeight: 44, justifyContent: "center" }}
    >
      <Text
        style={{
          ...theme.font.body,
          fontSize: 12,
          lineHeight: 16,
          color: theme.color.inkSecondary,
          textDecorationLine: "underline",
        }}
      >
        {label}
      </Text>
    </Tap>
  );

  const group = {
    backgroundColor: theme.color.card,
    borderRadius: theme.radius.card,
    overflow: "hidden",
  } as const;
  const separator = {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.color.line,
  };

  if (paid) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.color.background }}>
        <SheetHeader onClose={() => router.back()} />
        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: theme.space.screen,
            paddingTop: theme.space.sm,
            gap: theme.space.md,
          }}
        >
          <Text
            accessibilityRole="header"
            style={[
              theme.text.title,
              { textAlign: "center", color: theme.color.ink },
            ]}
          >
            {t("account.paywall.paid.title")}
          </Text>
          <Text
            style={[
              theme.text.body,
              { textAlign: "center", color: theme.color.inkSecondary },
            ]}
          >
            {t("account.paywall.paid.body", { store: STORE })}
          </Text>
        </ScrollView>
        {manageUrl !== null && (
          <BottomBar>
            <Button
              label={t("account.paywall.paid.manage")}
              icon="external"
              onPress={() => void Linking.openURL(manageUrl)}
            />
          </BottomBar>
        )}
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <SheetHeader onClose={() => router.back()} />

      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.xs,
          paddingBottom: theme.space.xl,
        }}
      >
        <View
          style={{ gap: theme.space.sm, paddingHorizontal: theme.space.sm }}
        >
          <Text
            accessibilityRole="header"
            style={[
              theme.text.heading,
              { textAlign: "center", color: theme.color.ink },
            ]}
          >
            {copy.title}
          </Text>
          <Text
            style={[
              theme.text.body,
              { textAlign: "center", color: theme.color.inkSecondary },
            ]}
          >
            {purchases === null ? copy.closed : copy.body}
          </Text>
        </View>

        <View style={[group, { marginTop: theme.space.xl }]}>
          <View
            style={{
              minHeight: 52,
              flexDirection: "row",
              alignItems: "center",
              gap: theme.space.md,
              paddingHorizontal: theme.space.lg,
            }}
          >
            <Text
              style={[
                theme.text.bodyStrong,
                { flex: 1, color: theme.color.ink },
              ]}
            >
              {t("account.paywall.plan")}
            </Text>
            {/* No price where there is nothing to buy: a button that cannot
                charge anyone must not name a sum. */}
            {purchases === null ? (
              <Text
                style={[theme.text.body, { color: theme.color.accentText }]}
              >
                {t("account.paywall.soon")}
              </Text>
            ) : (
              price !== null && (
                <Text
                  style={[theme.text.body, { color: theme.color.inkSecondary }]}
                >
                  {t("account.paywall.perMonth", { price })}
                </Text>
              )
            )}
          </View>
          {INCLUDED.map((line) => (
            <View key={line} style={{ paddingLeft: theme.space.lg }}>
              <View
                style={[
                  separator,
                  {
                    minHeight: 48,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: theme.space.md,
                    paddingRight: theme.space.lg,
                  },
                ]}
              >
                <Icon
                  name="check"
                  size={17}
                  weight="bold"
                  color={theme.color.accentText}
                />
                <Text
                  style={[theme.text.body, { flex: 1, color: theme.color.ink }]}
                >
                  {t(`account.paywall.included.${line}`)}
                </Text>
              </View>
            </View>
          ))}
        </View>

        <Text
          style={[
            theme.text.caption,
            {
              marginTop: theme.space.md,
              paddingHorizontal: theme.space.lg,
              color: theme.color.inkSecondary,
            },
          ]}
        >
          {t("account.paywall.alwaysFree")}
        </Text>
      </ScrollView>

      <BottomBar style={{ gap: theme.space.xs }}>
        {note !== null && (
          <Text
            accessibilityLiveRegion="polite"
            style={[
              theme.text.caption,
              { textAlign: "center", color: theme.color.inkOnSurface },
            ]}
          >
            {note}
          </Text>
        )}
        <Button
          label={
            purchases === null
              ? t("common.continue")
              : t("account.paywall.subscribe")
          }
          loading={busy}
          onPress={() => (purchases === null ? router.back() : void buy())}
        />
        {purchases !== null && (
          <Button
            label={copy.stay}
            variant="ghost"
            onPress={() => router.back()}
            style={{ minHeight: 44 }}
          />
        )}

        {/* Required by App Review next to a subscription: what renews, how to stop it, the terms. */}
        {purchases !== null && (
          <>
            <Text
              style={{
                ...theme.font.body,
                fontSize: 11,
                lineHeight: 14,
                textAlign: "center",
                color: theme.color.inkSecondary,
              }}
            >
              {price === null
                ? t("account.paywall.legal", { store: STORE })
                : t("account.paywall.legalWithPrice", { price, store: STORE })}
            </Text>
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                justifyContent: "center",
                columnGap: theme.space.md,
              }}
            >
              {link(
                t("account.paywall.links.terms"),
                () => void Linking.openURL(TERMS_URL)
              )}
              {link(
                t("account.paywall.links.privacy"),
                () => void Linking.openURL(PRIVACY_URL)
              )}
              {link(t("account.paywall.links.restore"), () => void restore())}
            </View>
          </>
        )}
      </BottomBar>
    </View>
  );
}
