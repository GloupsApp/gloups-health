import type { MealType } from "@gloups/contracts";
import { router } from "expo-router";
import type { TFunction } from "i18next";
import { memo } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Icon } from "@/components/icon";
import { Tap } from "@/components/tap";
import { formatMealType } from "@/lib/format";
import { useTheme } from "@/theme/use-theme";

/** When a meal still missing reads as skipped rather than not yet eaten. */
export const DUE_HOUR: Partial<Record<MealType, number>> = {
  breakfast: 11,
  dinner: 22,
  lunch: 15,
};

const absentLabel = (
  moment: MealType,
  fasted: boolean,
  date: string | undefined,
  t: TFunction
): string => {
  // Collation is feminine: "Collation sautée", "Noter la collation".
  const context = moment === "snack" ? "snack" : undefined;

  if (fasted) {
    return t("logging.absentMoment.skipped", {
      context,
      moment: formatMealType(moment),
    });
  }

  return date === undefined
    ? t("logging.absentMoment.notLogged", {
        context,
        moment: formatMealType(moment).toLowerCase(),
      })
    : t("logging.absentMoment.nothingLogged");
};

/**
 * A meal that did not happen, as a row in its own place in the journal: one
 * tap notes it after all, another says it was skipped, so the day reads as
 * whole rather than half written, and one more takes it back. A past day only offers to note it.
 */
const AbsentMomentCard = ({
  moment,
  fasted,
  onFasted,
  date,
}: {
  moment: MealType;
  fasted: boolean;
  onFasted?: (mealType: MealType, fasted: boolean) => void;
  /** The past day (YYYY-MM-DD) "Noter" adds to; today when absent. */
  date?: string;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  // Collation is feminine: "Collation sautée", "Noter la collation".
  const context = moment === "snack" ? "snack" : undefined;

  const label = absentLabel(moment, fasted, date, t);

  const action = fasted
    ? t("logging.absentMoment.undo")
    : t("logging.absentMoment.didNotEat");

  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: theme.color.card,
        flexDirection: "row",
        gap: 12,
        minHeight: 64,
        paddingLeft: theme.space.lg,
        paddingRight: theme.space.xs,
      }}
    >
      <View style={{ alignItems: "center", width: 44 }}>
        <View
          style={{
            alignItems: "center",
            backgroundColor: fasted ? theme.color.surface : theme.color.accent,
            borderRadius: 15,
            height: 30,
            justifyContent: "center",
            width: 30,
          }}
        >
          <Icon
            name={fasted ? "minus" : "plus"}
            size={15}
            weight="bold"
            color={fasted ? theme.color.inkSecondary : theme.color.onPrimary}
          />
        </View>
      </View>
      <View style={{ alignItems: "flex-start", flex: 1 }}>
        <Text style={[theme.text.body, { color: theme.color.ink }]}>
          {label}
        </Text>
        {/* Skipping is the quieter answer: under the label, where "Noter" stays the obvious one. */}
        {!fasted && onFasted !== undefined && (
          <Tap
            onPress={() => onFasted(moment, true)}
            accessibilityLabel={action}
            hitSlop={{ bottom: 12, right: 12, top: 6 }}
          >
            <Text style={[theme.text.meta, { color: theme.color.accentText }]}>
              {action}
            </Text>
          </Tap>
        )}
      </View>
      {fasted ? (
        onFasted !== undefined && (
          <Tap
            onPress={() => onFasted(moment, false)}
            accessibilityLabel={`${action}, ${label.toLowerCase()}`}
            style={{
              justifyContent: "center",
              minHeight: 44,
              paddingHorizontal: theme.space.md,
            }}
          >
            <Text style={[theme.text.label, { color: theme.color.accentText }]}>
              {action}
            </Text>
          </Tap>
        )
      ) : (
        // The moment is read from what the photo shows, not passed along.
        <Tap
          onPress={() => router.push({ params: { date }, pathname: "/camera" })}
          accessibilityLabel={t("logging.absentMoment.logLabel", {
            context,
            moment: formatMealType(moment).toLowerCase(),
          })}
          style={{
            justifyContent: "center",
            minHeight: 44,
            paddingHorizontal: theme.space.md,
          }}
        >
          <Text style={[theme.text.label, { color: theme.color.accentText }]}>
            {t("logging.absentMoment.log")}
          </Text>
        </Tap>
      )}
    </View>
  );
};

export const AbsentMoment = memo(AbsentMomentCard);
