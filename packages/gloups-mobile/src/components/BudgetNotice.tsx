import type { DaySummary } from "@gloups/contracts";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Icon } from "@/components/Icon";
import { Tap } from "@/components/Tap";
import { formatDecimal } from "@/i18n/format";
import { formatCalories } from "@/lib/format";
import { formatKg } from "@/lib/progress-format";
import { useTheme } from "@/theme/useTheme";

/**
 * What the fortnight review did, said once on the day screen. The objective
 * moves on its own because a figure nobody validates is a figure that stays
 * wrong, but it never moves quietly: this says what changed, why, and puts the
 * calories back on one tap.
 */
export function BudgetNotice({
  adjustment,
  onSeen,
  onUndo,
}: {
  adjustment: NonNullable<DaySummary["adjustment"]>;
  onSeen: () => void;
  onUndo: () => void;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const removed = adjustment.deltaKcal < 0;
  // The pace chosen, as the profile offers it; the pace measured, as Progrès shows it.
  const asked = formatDecimal(Math.abs(adjustment.askedKgPerWeek));
  const observed = formatKg(Math.abs(adjustment.observedKgPerWeek));
  const hungry = adjustment.hungryDays;

  // held is the review where the weight allowed a deeper cut and the evenings
  // did not, strained the one where the rate itself is what has to give, and
  // under_floor the one where the days eaten are too thin, not the objective.
  const said =
    adjustment.verdict === "adjusted"
      ? {
          title: t("home.budget.adjustedTitle", {
            kcal: formatCalories(adjustment.budgetKcal),
          }),
          body:
            adjustment.askedKgPerWeek === 0
              ? t("home.budget.adjustedMaintain", { kg: observed })
              : adjustment.observedKgPerWeek < 0
                ? t("home.budget.adjustedLosing", { kg: observed, asked })
                : t("home.budget.adjustedGaining", { kg: observed, asked }),
        }
      : adjustment.verdict === "under_floor"
        ? {
            title: t("home.budget.underFloorTitle", {
              kcal: formatCalories(adjustment.budgetKcal),
            }),
            body: t("home.budget.underFloorBody", { kg: observed }),
          }
        : adjustment.verdict === "held"
          ? {
              title: t("home.budget.unchangedTitle", {
                kcal: formatCalories(adjustment.budgetKcal),
              }),
              body: t("home.budget.heldBody", { hungry }),
            }
          : {
              title: t("home.budget.unchangedTitle", {
                kcal: formatCalories(adjustment.budgetKcal),
              }),
              body: t("home.budget.strainedBody", { hungry }),
            };

  const tint =
    adjustment.verdict === "adjusted"
      ? theme.color.positiveText
      : theme.color.accentText;
  const button = {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: theme.space.sm,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surface,
    alignItems: "center",
    justifyContent: "center",
  } as const;

  return (
    <View
      style={{
        marginTop: theme.space.lg,
        marginHorizontal: theme.space.screen,
        backgroundColor: theme.color.card,
        borderRadius: theme.radius.card,
        padding: theme.space.lg,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-start",
          gap: theme.space.md,
        }}
      >
        <View
          style={{
            width: 32,
            height: 32,
            borderRadius: 16,
            backgroundColor:
              adjustment.verdict === "adjusted"
                ? theme.color.positiveSoft
                : theme.color.surface,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon
            name={
              adjustment.verdict !== "adjusted"
                ? "exclamation"
                : removed
                  ? "minus"
                  : "plus"
            }
            size={15}
            weight="bold"
            color={tint}
          />
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={[theme.text.label, { color: theme.color.ink }]}>
            {said.title}
          </Text>
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {said.body}
          </Text>
        </View>
      </View>

      <View
        style={{
          flexDirection: "row",
          gap: theme.space.sm,
          marginTop: theme.space.md,
        }}
      >
        <Tap onPress={onSeen} style={button}>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[theme.text.meta, { color: theme.color.ink }]}
          >
            {t("home.budget.gotIt")}
          </Text>
        </Tap>
        {adjustment.verdict === "adjusted" ? (
          <Tap
            onPress={onUndo}
            accessibilityHint={t("home.budget.undoHint")}
            style={button}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[theme.text.meta, { color: theme.color.ink }]}
            >
              {t("home.budget.keepOld")}
            </Text>
          </Tap>
        ) : adjustment.verdict === "under_floor" ? null : (
          /* Nothing to undo: what this fortnight suggests is a gentler rate. */
          <Tap
            onPress={() => router.push("/settings/profile")}
            accessibilityHint={t("home.budget.slowHint")}
            style={button}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[theme.text.meta, { color: theme.color.ink }]}
            >
              {t("home.budget.slow")}
            </Text>
          </Tap>
        )}
        <Tap
          onPress={() => router.push("/activity")}
          accessibilityHint={t("home.budget.whyHint")}
          style={button}
        >
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[theme.text.meta, { color: theme.color.accentText }]}
          >
            {t("home.budget.why")}
          </Text>
        </Tap>
      </View>
    </View>
  );
}
