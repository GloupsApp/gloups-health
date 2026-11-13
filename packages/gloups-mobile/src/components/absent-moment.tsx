import type { MealType } from "@gloups/contracts";
import { router } from "expo-router";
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

/**
 * A meal that did not happen, as a row in its own place in the journal: one
 * tap notes it after all, another says it was skipped, so the day reads as
 * whole rather than half written, and one more takes it back. A past day only offers to note it.
 */
export const AbsentMoment = memo(
  ({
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
    const label = fasted
      ? t("logging.absentMoment.skipped", {
          moment: formatMealType(moment),
          context,
        })
      : date === undefined
        ? t("logging.absentMoment.notLogged", {
            moment: formatMealType(moment).toLowerCase(),
            context,
          })
        : t("logging.absentMoment.nothingLogged");
    const action = fasted
      ? t("logging.absentMoment.undo")
      : t("logging.absentMoment.didNotEat");

    return (
      <View
        style={{
          minHeight: 64,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          backgroundColor: theme.color.card,
          paddingLeft: theme.space.lg,
          paddingRight: theme.space.xs,
        }}
      >
        <View style={{ width: 44, alignItems: "center" }}>
          <View
            style={{
              width: 30,
              height: 30,
              borderRadius: 15,
              backgroundColor: fasted
                ? theme.color.surface
                : theme.color.accent,
              alignItems: "center",
              justifyContent: "center",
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
        <View style={{ flex: 1, alignItems: "flex-start" }}>
          <Text style={[theme.text.body, { color: theme.color.ink }]}>
            {label}
          </Text>
          {/* Skipping is the quieter answer: under the label, where "Noter" stays the obvious one. */}
          {!fasted && onFasted !== undefined && (
            <Tap
              onPress={() => onFasted(moment, true)}
              accessibilityLabel={action}
              hitSlop={{ top: 6, bottom: 12, right: 12 }}
            >
              <Text
                style={[theme.text.meta, { color: theme.color.accentText }]}
              >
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
                minHeight: 44,
                paddingHorizontal: theme.space.md,
                justifyContent: "center",
              }}
            >
              <Text
                style={[theme.text.label, { color: theme.color.accentText }]}
              >
                {action}
              </Text>
            </Tap>
          )
        ) : (
          // The moment is read from what the photo shows, not passed along.
          <Tap
            onPress={() =>
              router.push({ pathname: "/camera", params: { date } })
            }
            accessibilityLabel={t("logging.absentMoment.logLabel", {
              moment: formatMealType(moment).toLowerCase(),
              context,
            })}
            style={{
              minHeight: 44,
              paddingHorizontal: theme.space.md,
              justifyContent: "center",
            }}
          >
            <Text style={[theme.text.label, { color: theme.color.accentText }]}>
              {t("logging.absentMoment.log")}
            </Text>
          </Tap>
        )}
      </View>
    );
  }
);
