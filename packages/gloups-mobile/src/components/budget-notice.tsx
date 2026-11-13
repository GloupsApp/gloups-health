import type { DaySummary } from "@gloups/contracts";
import { router } from "expo-router";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Icon } from "@/components/icon";
import type { IconName } from "@/components/icon";
import { Tap } from "@/components/tap";
import { formatDecimal } from "@/i18n/format";
import { formatCalories } from "@/lib/format";
import { formatKg } from "@/lib/progress-format";
import { useTheme } from "@/theme/use-theme";

type Adjustment = NonNullable<DaySummary["adjustment"]>;

const adjustedBody = (adjustment: Adjustment, t: TFunction): string => {
  // The pace chosen, as the profile offers it; the pace measured, as Progrès shows it.
  const asked = formatDecimal(Math.abs(adjustment.askedKgPerWeek));
  const observed = formatKg(Math.abs(adjustment.observedKgPerWeek));

  if (adjustment.askedKgPerWeek === 0) {
    return t("home.budget.adjustedMaintain", { kg: observed });
  }

  return adjustment.observedKgPerWeek < 0
    ? t("home.budget.adjustedLosing", { asked, kg: observed })
    : t("home.budget.adjustedGaining", { asked, kg: observed });
};

/** What the notice says: its heading, then why. */
interface Said {
  body: string;
  title: string;
}

const saidOf = (adjustment: Adjustment, t: TFunction): Said => {
  const kcal = formatCalories(adjustment.budgetKcal);
  const hungry = adjustment.hungryDays;

  if (adjustment.verdict === "adjusted") {
    return {
      body: adjustedBody(adjustment, t),
      title: t("home.budget.adjustedTitle", { kcal }),
    };
  }

  if (adjustment.verdict === "under_floor") {
    return {
      body: t("home.budget.underFloorBody", {
        kg: formatKg(Math.abs(adjustment.observedKgPerWeek)),
      }),
      title: t("home.budget.underFloorTitle", { kcal }),
    };
  }

  return {
    body:
      adjustment.verdict === "held"
        ? t("home.budget.heldBody", { hungry })
        : t("home.budget.strainedBody", { hungry }),
    title: t("home.budget.unchangedTitle", { kcal }),
  };
};

const iconOf = (adjustment: Adjustment): IconName => {
  if (adjustment.verdict !== "adjusted") {
    return "exclamation";
  }

  return adjustment.deltaKcal < 0 ? "minus" : "plus";
};

/**
 * What the fortnight review did, said once on the day screen. The objective
 * moves on its own because a figure nobody validates is a figure that stays
 * wrong, but it never moves quietly: this says what changed, why, and puts the
 * calories back on one tap.
 */
export const BudgetNotice = ({
  adjustment,
  onSeen,
  onUndo,
}: {
  adjustment: Adjustment;
  onSeen: () => void;
  onUndo: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  // held is the review where the weight allowed a deeper cut and the evenings
  // did not, strained the one where the rate itself is what has to give, and
  // under_floor the one where the days eaten are too thin, not the objective.
  const said = saidOf(adjustment, t);

  const tint =
    adjustment.verdict === "adjusted"
      ? theme.color.positiveText
      : theme.color.accentText;

  const button = {
    alignItems: "center",
    backgroundColor: theme.color.surface,
    borderRadius: theme.radius.pill,
    flex: 1,
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: theme.space.sm,
  } as const;

  return (
    <View
      style={{
        backgroundColor: theme.color.card,
        borderRadius: theme.radius.card,
        marginHorizontal: theme.space.screen,
        marginTop: theme.space.lg,
        padding: theme.space.lg,
      }}
    >
      <View
        style={{
          alignItems: "flex-start",
          flexDirection: "row",
          gap: theme.space.md,
        }}
      >
        <View
          style={{
            alignItems: "center",
            backgroundColor:
              adjustment.verdict === "adjusted"
                ? theme.color.positiveSoft
                : theme.color.surface,
            borderRadius: 16,
            height: 32,
            justifyContent: "center",
            width: 32,
          }}
        >
          <Icon
            name={iconOf(adjustment)}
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
        ) : (
          adjustment.verdict !== "under_floor" && (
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
          )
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
};
