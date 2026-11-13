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
import { BottomBar } from "@/components/bottom-bar";
import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { SheetHeader } from "@/components/sheet-header";
import { Tap } from "@/components/tap";
import { PRIVACY_URL, TERMS_URL } from "@/lib/links";
import { useMeStore } from "@/store/me";
import { useTheme } from "@/theme/use-theme";

const INCLUDED = ["photos", "coach"] as const;

const STORE = Platform.OS === "android" ? "Google Play" : "App Store";

type Reason = "quota" | "low" | "settings" | "coach";

const PaywallScreen = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const { reason: asked } = useLocalSearchParams<{ reason?: string }>();

  const reason: Reason =
    asked === "low" || asked === "settings" || asked === "coach"
      ? asked
      : "quota";

  // What brought the person here, said first; `closed` is for when nothing can be bought yet.
  const copy = {
    body: t(`account.paywall.reasons.${reason}.body`),
    closed: t(`account.paywall.reasons.${reason}.closed`),
    stay: t(`account.paywall.reasons.${reason}.stay`),
    title: t(`account.paywall.reasons.${reason}.title`),
  };

  const paid = useMeStore((state) => state.tier === "paid");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [price, setPrice] = useState<string | null>(null);
  const [manageUrl, setManageUrl] = useState<string | null>(null);

  const purchases = getPurchasesBridge();

  useEffect(() => {
    if (purchases === null) {
      return;
    }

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
    }

    setBusy(false);
  };

  const purchase = async (bridge: NonNullable<typeof purchases>) => {
    const outcome = await bridge.purchaseMonthly();

    if (outcome.status === "purchased") {
      if (await useMeStore.getState().waitForPaid()) {
        router.back();

        return;
      }

      setNote(t("account.paywall.purchasePending"));

      return;
    }

    if (outcome.status === "cancelled") {
      return;
    }

    setNote(
      outcome.status === "unavailable"
        ? t("account.paywall.offerUnavailable")
        : t("account.paywall.purchaseFailed")
    );
  };

  const buy = async () => {
    if (!purchases) {
      setNote(t("account.paywall.notAvailable"));

      return;
    }

    setBusy(true);
    await purchase(purchases).finally(() => setBusy(false));
  };

  const link = (label: string, onPress: () => void) => (
    <Tap
      onPress={onPress}
      accessibilityRole="link"
      style={{ justifyContent: "center", minHeight: 44 }}
    >
      <Text
        style={{
          ...theme.font.body,
          color: theme.color.inkSecondary,
          fontSize: 12,
          lineHeight: 16,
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
    borderTopColor: theme.color.line,
    borderTopWidth: StyleSheet.hairlineWidth,
  };

  if (paid) {
    return (
      <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
        <SheetHeader onClose={() => router.back()} />
        <ScrollView
          contentContainerStyle={{
            gap: theme.space.md,
            paddingHorizontal: theme.space.screen,
            paddingTop: theme.space.sm,
          }}
        >
          <Text
            accessibilityRole="header"
            style={[
              theme.text.title,
              { color: theme.color.ink, textAlign: "center" },
            ]}
          >
            {t("account.paywall.paid.title")}
          </Text>
          <Text
            style={[
              theme.text.body,
              { color: theme.color.inkSecondary, textAlign: "center" },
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
              onPress={() => {
                void Linking.openURL(manageUrl);
              }}
            />
          </BottomBar>
        )}
      </View>
    );
  }

  return (
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <SheetHeader onClose={() => router.back()} />

      <ScrollView
        contentContainerStyle={{
          paddingBottom: theme.space.xl,
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.xs,
        }}
      >
        <View
          style={{ gap: theme.space.sm, paddingHorizontal: theme.space.sm }}
        >
          <Text
            accessibilityRole="header"
            style={[
              theme.text.heading,
              { color: theme.color.ink, textAlign: "center" },
            ]}
          >
            {copy.title}
          </Text>
          <Text
            style={[
              theme.text.body,
              { color: theme.color.inkSecondary, textAlign: "center" },
            ]}
          >
            {purchases === null ? copy.closed : copy.body}
          </Text>
        </View>

        <View style={[group, { marginTop: theme.space.xl }]}>
          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              gap: theme.space.md,
              minHeight: 52,
              paddingHorizontal: theme.space.lg,
            }}
          >
            <Text
              style={[
                theme.text.bodyStrong,
                { color: theme.color.ink, flex: 1 },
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
                    alignItems: "center",
                    flexDirection: "row",
                    gap: theme.space.md,
                    minHeight: 48,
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
                  style={[theme.text.body, { color: theme.color.ink, flex: 1 }]}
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
              color: theme.color.inkSecondary,
              marginTop: theme.space.md,
              paddingHorizontal: theme.space.lg,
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
              { color: theme.color.inkOnSurface, textAlign: "center" },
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
          onPress={() => {
            if (purchases === null) {
              router.back();
            } else {
              void buy();
            }
          }}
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
                color: theme.color.inkSecondary,
                fontSize: 11,
                lineHeight: 14,
                textAlign: "center",
              }}
            >
              {price === null
                ? t("account.paywall.legal", { store: STORE })
                : t("account.paywall.legalWithPrice", { price, store: STORE })}
            </Text>
            <View
              style={{
                columnGap: theme.space.md,
                flexDirection: "row",
                flexWrap: "wrap",
                justifyContent: "center",
              }}
            >
              {link(t("account.paywall.links.terms"), () => {
                void Linking.openURL(TERMS_URL);
              })}
              {link(t("account.paywall.links.privacy"), () => {
                void Linking.openURL(PRIVACY_URL);
              })}
              {link(t("account.paywall.links.restore"), () => {
                void restore();
              })}
            </View>
          </>
        )}
      </BottomBar>
    </View>
  );
};

export default PaywallScreen;
