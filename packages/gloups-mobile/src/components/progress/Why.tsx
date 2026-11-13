import type { Progress } from "@gloups/contracts";
import type { TFunction } from "i18next";
import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Tap } from "@/components/Tap";
import { formatKcal } from "@/lib/format";
import { formatDay, formatKg } from "@/lib/progress-format";
import { useTheme } from "@/theme/useTheme";

/** Under this gap between the arithmetic and the scale, they agree. */
const AGREE_KG_PER_WEEK = 0.15;

/**
 * Why the weight moves the way it does: the addition the daily objective is built on,
 * then whether the scale agrees with it, then the evenings. Shown only with one of them to tell.
 */
export const Why = memo(function Why({ progress }: { progress: Progress }) {
  const theme = useTheme();
  const { t } = useTranslation();
  const [why, setWhy] = useState(false);
  const kgPerWeek = (value: number) =>
    t("home.progress.kgPerWeek", { kg: formatKg(value, true) });
  const { balance, hunger, corrections } = progress;

  const gap = balance === null ? 0 : balance.spentKcal - balance.eatenKcal;
  const drift =
    balance === null || balance.observedKgPerWeek === null
      ? 0
      : balance.observedKgPerWeek - balance.expectedKgPerWeek;
  const disagrees = Math.abs(drift) >= AGREE_KG_PER_WEEK;
  const figure = (value: string, label: string, tint?: string) => (
    <View
      style={{
        flex: 1,
        alignItems: "center",
        borderRadius: 12,
        paddingVertical: 6,
        backgroundColor: tint ?? "transparent",
      }}
    >
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
        style={[theme.text.figure, { color: theme.color.ink }]}
      >
        {value}
      </Text>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
        style={{
          ...theme.font.bodyBold,
          fontSize: 14,
          lineHeight: 19,
          color: theme.color.inkTertiary,
        }}
      >
        {label}
      </Text>
    </View>
  );
  const sign = (text: string) => (
    <Text
      style={{
        ...theme.font.bodyHeavy,
        fontSize: 18,
        color: theme.color.inkTertiary,
      }}
    >
      {text}
    </Text>
  );
  const line = { ...theme.text.body, color: theme.color.inkOnSurface };

  return (
    <View
      style={{
        paddingHorizontal: theme.space.lg,
        paddingTop: theme.space.xs,
        paddingBottom: theme.space.lg,
        gap: 12,
      }}
    >
      {balance !== null && (
        <>
          <Text
            style={{
              ...theme.text.caption,
              fontSize: 15,
              lineHeight: 20,
              color: theme.color.inkTertiary,
            }}
          >
            {t("home.progress.why.perDay")}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            {figure(
              formatKcal(balance.spentKcal),
              t("home.progress.why.spent")
            )}
            {sign("−")}
            {figure(
              formatKcal(balance.eatenKcal),
              t("home.progress.why.eaten")
            )}
            {sign("=")}
            {figure(
              formatKcal(Math.abs(gap)),
              gap >= 0
                ? t("home.progress.why.under")
                : t("home.progress.why.over"),
              theme.color.surface
            )}
          </View>
          <Text style={line}>
            {balance.observedKgPerWeek === null
              ? t("home.progress.why.expected", {
                  expected: kgPerWeek(balance.expectedKgPerWeek),
                })
              : disagrees
                ? t("home.progress.why.disagrees", {
                    expected: kgPerWeek(balance.expectedKgPerWeek),
                    observed: kgPerWeek(balance.observedKgPerWeek),
                  })
                : t("home.progress.why.agrees", {
                    expected: kgPerWeek(balance.expectedKgPerWeek),
                  })}
          </Text>
          {disagrees && (
            <Tap
              onPress={() => setWhy((was) => !was)}
              accessibilityState={{ expanded: why }}
              style={{
                minHeight: 44,
                justifyContent: "center",
                alignSelf: "flex-start",
              }}
            >
              <Text
                style={[theme.text.label, { color: theme.color.accentText }]}
              >
                {t("home.progress.why.whyLink")}
              </Text>
            </Tap>
          )}
          {disagrees && why && (
            <Text style={line}>
              {`${drift > 0 ? t("home.progress.why.burnsLess") : t("home.progress.why.burnsMore")}${
                balance.nextReview === null
                  ? ""
                  : ` ${t("home.progress.why.nextReview", { date: formatDay(balance.nextReview) })}`
              }`}
            </Text>
          )}
        </>
      )}

      {hunger.answered > 0 && (
        <Text style={line}>
          {`${t("home.progress.why.hunger", { count: hunger.hungry, answered: hunger.answered })}${
            hunger.factor === "snack"
              ? t("home.progress.why.hungerSnack")
              : hunger.factor === "protein"
                ? t("home.progress.why.hungerProtein")
                : "."
          }`}
        </Text>
      )}

      {corrections !== null && (
        <Text
          style={{
            ...theme.text.body,
            fontSize: 15,
            lineHeight: 20,
            color: theme.color.inkTertiary,
          }}
        >
          {t("home.progress.why.corrections", {
            bias: describeBias(corrections, t),
          })}
        </Text>
      )}
    </View>
  );
});

/** What the estimates get wrong, said the way a person would. */
function describeBias(
  corrections: { bias: number; spread: number },
  t: TFunction
): string {
  const amount = Math.round(Math.abs(corrections.bias) * 100);
  if (amount < 5)
    return t("home.progress.why.bias.accurate", {
      spread: Math.round(corrections.spread * 100),
    });
  return corrections.bias > 0
    ? t("home.progress.why.bias.over", { amount })
    : t("home.progress.why.bias.under", { amount });
}
