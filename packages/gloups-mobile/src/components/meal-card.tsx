import type { Meal } from "@gloups/contracts";
import { memo } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Tap } from "@/components/tap";
import { formatKcal, formatMealType, formatTime } from "@/lib/format";
import { useTheme } from "@/theme/use-theme";

import { Icon } from "./icon";
import { MealPhoto } from "./meal-photo";

/** Where a hairline between two rows starts: past the thumbnail, as in an iOS list. */
export const ROW_INSET = 72;

const Row = ({
  meal,
  onOpen,
  moment = true,
}: {
  meal: Meal;
  /** Stable across renders, or the row redraws with the list. */
  onOpen?: (id: string) => void;
  /** Left out where a heading above already names it. */
  moment?: boolean;
}) => {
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
              kcal: formatKcal(meal.totalKcal),
              moment: formatMealType(meal.mealType).toLowerCase(),
              time: formatTime(meal.eatenAt),
              title: meal.title,
            })
      }
      accessibilityHint={
        onOpen === undefined || pending
          ? undefined
          : t("logging.mealCard.openHint")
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
        <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
          <Text
            numberOfLines={2}
            style={[
              theme.text.bodyStrong,
              { color: theme.color.ink, flexShrink: 1 },
            ]}
          >
            {meal.title}
          </Text>
          {/* Something in it the model was not sure of, and nobody has settled yet. */}
          {meal.items.some((item) => item.confidence < 0.5) && (
            <View
              accessibilityLabel={t("logging.mealCard.unsure")}
              style={{
                backgroundColor: theme.color.accent,
                borderRadius: 4,
                height: 8,
                width: 8,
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
          { color: theme.color.inkSecondary, fontSize: 15 },
        ]}
      >
        {pending ? "..." : `${formatKcal(meal.totalKcal)}\u00A0cal`}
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
};

/**
 * A meal as a row of a grouped list; the card around it and the hairlines
 * between rows belong to the list. It redraws when its own meal changes, not when the list does.
 */
export const MealCard = memo(Row);
