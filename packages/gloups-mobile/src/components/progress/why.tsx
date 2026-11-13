import type { Progress } from "@gloups/contracts";
import type { TFunction } from "i18next";
import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Tap } from "@/components/tap";
import { formatKcal } from "@/lib/format";
import { formatDay, formatKg } from "@/lib/progress-format";
import { useTheme } from "@/theme/use-theme";

/** Under this gap between the arithmetic and the scale, they agree. */
const AGREE_KG_PER_WEEK = 0.15;

/** What the estimates get wrong, said the way a person would. */
const describeBias = (
  corrections: { bias: number; spread: number },
  t: TFunction
): string => {
  const amount = Math.round(Math.abs(corrections.bias) * 100);

  if (amount < 5) {
    return t("home.progress.why.bias.accurate", {
      spread: Math.round(corrections.spread * 100),
    });
  }

  return corrections.bias > 0
    ? t("home.progress.why.bias.over", { amount })
    : t("home.progress.why.bias.under", { amount });
};

/** What the scale says of the arithmetic: nothing yet, that it agrees, or how far apart they are. */
const scaleLine = (
  expected: number,
  observed: number | null,
  disagrees: boolean,
  kgPerWeek: (value: number) => string,
  t: TFunction
): string => {
  if (observed === null) {
    return t("home.progress.why.expected", { expected: kgPerWeek(expected) });
  }

  return disagrees
    ? t("home.progress.why.disagrees", {
        expected: kgPerWeek(expected),
        observed: kgPerWeek(observed),
      })
    : t("home.progress.why.agrees", { expected: kgPerWeek(expected) });
};

/** How the hunger sentence ends: with what seems to cause it, or a plain full stop. */
const hungerEnding = (
  factor: Progress["hunger"]["factor"],
  t: TFunction
): string => {
  if (factor === "snack") {
    return t("home.progress.why.hungerSnack");
  }

  return factor === "protein" ? t("home.progress.why.hungerProtein") : ".";
};

/**
 * Why the weight moves the way it does: the addition the daily objective is built on,
 * then whether the scale agrees with it, then the evenings. Shown only with one of them to tell.
 */
const WhyView = ({ progress }: { progress: Progress }) => {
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
        alignItems: "center",
        backgroundColor: tint ?? "transparent",
        borderRadius: 12,
        flex: 1,
        paddingVertical: 6,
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
          color: theme.color.inkTertiary,
          fontSize: 14,
          lineHeight: 19,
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
        color: theme.color.inkTertiary,
        fontSize: 18,
      }}
    >
      {text}
    </Text>
  );

  const line = { ...theme.text.body, color: theme.color.inkOnSurface };

  return (
    <View
      style={{
        gap: 12,
        paddingBottom: theme.space.lg,
        paddingHorizontal: theme.space.lg,
        paddingTop: theme.space.xs,
      }}
    >
      {balance !== null && (
        <>
          <Text
            style={{
              ...theme.text.caption,
              color: theme.color.inkTertiary,
              fontSize: 15,
              lineHeight: 20,
            }}
          >
            {t("home.progress.why.perDay")}
          </Text>
          <View style={{ alignItems: "center", flexDirection: "row", gap: 4 }}>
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
            {scaleLine(
              balance.expectedKgPerWeek,
              balance.observedKgPerWeek,
              disagrees,
              kgPerWeek,
              t
            )}
          </Text>
          {disagrees && (
            <Tap
              onPress={() => setWhy((was) => !was)}
              accessibilityState={{ expanded: why }}
              style={{
                alignSelf: "flex-start",
                justifyContent: "center",
                minHeight: 44,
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
          {`${t("home.progress.why.hunger", { answered: hunger.answered, count: hunger.hungry })}${hungerEnding(
            hunger.factor,
            t
          )}`}
        </Text>
      )}

      {corrections !== null && (
        <Text
          style={{
            ...theme.text.body,
            color: theme.color.inkTertiary,
            fontSize: 15,
            lineHeight: 20,
          }}
        >
          {t("home.progress.why.corrections", {
            bias: describeBias(corrections, t),
          })}
        </Text>
      )}
    </View>
  );
};

export const Why = memo(WhyView);
