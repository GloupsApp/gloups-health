import type { PlannedMeal } from "@gloups/contracts";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { DishArt } from "@/components/dish-art";
import { Icon } from "@/components/icon";
import { Tap } from "@/components/tap";
import { formatKcal, formatMealType } from "@/lib/format";
import { plannedLabel } from "@/lib/planned";
import { useTheme } from "@/theme/use-theme";

/**
 * A meal decided but not eaten, as a row of a grouped list. Its drawing is
 * faded and its figure grey, because the day it describes has not happened:
 * the figure is a promise, not a measure.
 */
export const PlannedCard = ({
  meal,
  hour,
  usual = false,
  onPress,
}: {
  meal: Pick<PlannedMeal, "title" | "mealType" | "totalKcal"> & {
    batchId?: string | null;
  };
  /** When it is usually eaten, so the row sits in the day like the others. */
  hour?: string;
  /** The meal eaten every day at this moment, which one tap adds as it is. */
  usual?: boolean;
  onPress?: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const mealName = formatMealType(meal.mealType);
  const kcal = formatKcal(meal.totalKcal);
  const snack = meal.mealType === "snack";
  const planned = plannedLabel(meal.mealType);

  return (
    <Tap
      onPress={onPress}
      disabled={onPress === undefined}
      // A row shown only to be read is inert, not unavailable, and keeps its colours.
      dim={false}
      accessibilityLabel={
        usual
          ? t(
              snack
                ? "planning.plannedCard.usualA11y.snack"
                : "planning.plannedCard.usualA11y.meal",
              {
                kcal,
                mealLower: mealName.toLowerCase(),
                title: meal.title,
              }
            )
          : t("planning.plannedCard.plannedA11y", {
              kcal,
              planned,
              title: meal.title,
            })
      }
      style={{
        alignItems: "center",
        backgroundColor: theme.color.card,
        flexDirection: "row",
        gap: 12,
        minHeight: 64,
        paddingLeft: theme.space.lg,
        paddingRight: theme.space.md,
        paddingVertical: 10,
      }}
    >
      <View style={{ opacity: 0.55 }}>
        <DishArt
          title={meal.title}
          mealType={meal.mealType}
          size={44}
          radius={10}
        />
      </View>

      <View style={{ flex: 1, gap: 1 }}>
        <Text
          numberOfLines={2}
          style={[theme.text.bodyStrong, { color: theme.color.ink }]}
        >
          {meal.title}
        </Text>
        <Text
          numberOfLines={2}
          style={[theme.text.caption, { color: theme.color.inkSecondary }]}
        >
          {/* A usual snack is only offered after dinner, where it is the dessert. */}
          {usual
            ? t(
                snack
                  ? "planning.plannedCard.usual.snack"
                  : "planning.plannedCard.usual.meal",
                { meal: mealName, mealLower: mealName.toLowerCase() }
              )
            : [
                planned,
                meal.batchId ? t("planning.plannedCard.batchBox") : null,
                hour === undefined
                  ? null
                  : t("planning.plannedCard.around", { hour }),
              ]
                .filter((part) => part !== null)
                .join(" · ")}
        </Text>
      </View>

      <Text
        style={[
          theme.text.body,
          { color: theme.color.inkSecondary, fontSize: 15 },
        ]}
      >
        {`${kcal}\u00A0cal`}
      </Text>

      {onPress !== undefined &&
        (usual ? (
          <Icon
            name="plus"
            size={15}
            weight="bold"
            color={theme.color.accentText}
          />
        ) : (
          <Icon
            name="chevron"
            size={13}
            weight="bold"
            color={theme.color.inkTertiary}
          />
        ))}
    </Tap>
  );
};
