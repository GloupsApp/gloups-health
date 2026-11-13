import type { Meal } from "@gloups/contracts";
import { memo } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Tap } from "@/components/Tap";
import { formatKcal, formatMealType, formatTime } from "@/lib/format";
import { useTheme } from "@/theme/useTheme";

import { Icon } from "./Icon";
import { MealPhoto } from "./MealPhoto";

/** Where a hairline between two rows starts: past the thumbnail, as in an iOS list. */
export const ROW_INSET = 72;

function Row({
  meal,
  onOpen,
  moment = true,
}: {
  meal: Meal;
  /** Stable across renders, or the row redraws with the list. */
  onOpen?: (id: string) => void;
  /** Left out where a heading above already names it. */
  moment?: boolean;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const pending = meal.status === "pending";
  const when = moment
    ? `${formatMealType(meal.mealType)} · ${formatTime(meal.eatenAt)}`
    : formatTime(meal.eatenAt);

  return (
    <Tap
      onPress={() => onOpen?.(meal.id)}
      disabled={onOpen === undefined || pending}
      // A row shown only to be read is inert, not unavailable, and keeps its colours.
      dim={onOpen !== undefined}
      accessibilityLabel={
        pending
          ? t("logging.mealCard.pendingLabel", { title: meal.title })
          : t("logging.mealCard.label", {
              title: meal.title,
              kcal: formatKcal(meal.totalKcal),
              moment: formatMealType(meal.mealType).toLowerCase(),
              time: formatTime(meal.eatenAt),
            })
      }
      accessibilityHint={
        onOpen === undefined || pending
          ? undefined
          : t("logging.mealCard.openHint")
      }
      style={{
        minHeight: 64,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        backgroundColor: theme.color.card,
        paddingVertical: 10,
        paddingLeft: theme.space.lg,
        paddingRight: theme.space.md,
      }}
    >
      <MealPhoto
        mealId={meal.id}
        hasPhoto={meal.hasPhoto}
        title={meal.title}
        mealType={meal.mealType}
        mealSource={meal.source}
        size={44}
        radius={10}
      />
      <View style={{ flex: 1, gap: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Text
            numberOfLines={2}
            style={[
              theme.text.bodyStrong,
              { flexShrink: 1, color: theme.color.ink },
            ]}
          >
            {meal.title}
          </Text>
          {/* Something in it the model was not sure of, and nobody has settled yet. */}
          {meal.items.some((item) => item.confidence < 0.5) && (
            <View
              accessibilityLabel={t("logging.mealCard.unsure")}
              style={{
                width: 8,
                height: 8,
                borderRadius: 4,
                backgroundColor: theme.color.accent,
              }}
            />
          )}
        </View>
        <Text
          numberOfLines={1}
          style={[theme.text.caption, { color: theme.color.inkSecondary }]}
        >
          {pending ? t("logging.mealCard.pending") : when}
        </Text>
      </View>
      <Text
        style={[
          theme.text.body,
          { fontSize: 15, color: theme.color.inkSecondary },
        ]}
      >
        {pending ? "..." : `${formatKcal(meal.totalKcal)}\u00a0cal`}
      </Text>
      {/* The iOS disclosure mark: nothing else says this row opens. */}
      {onOpen !== undefined && !pending && (
        <Icon
          name="chevron"
          size={13}
          weight="bold"
          color={theme.color.inkTertiary}
        />
      )}
    </Tap>
  );
}

/**
 * A meal as a row of a grouped list; the card around it and the hairlines
 * between rows belong to the list. It redraws when its own meal changes, not when the list does.
 */
export const MealCard = memo(Row);
