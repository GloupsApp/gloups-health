import { COUNTED_CONFIDENCE } from "@gloups/contracts";
import type { Meal, MealItem, MealTip, MealType } from "@gloups/contracts";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import Animated from "react-native-reanimated";

import { Eyebrow } from "@/components/eyebrow";
import { Icon } from "@/components/icon";
import { Rise } from "@/components/rise";
import { Tap } from "@/components/tap";
import { formatCalories } from "@/lib/format";
import { arrive, STAGGER_MS } from "@/theme/motion";
import { useTheme } from "@/theme/use-theme";

import { MealHeadline } from "./meal-headline";
import { MealItemRow } from "./meal-item-row";

/**
 * The one thing a photo cannot tell: how it was cooked. The estimate counted
 * some fat it never saw; the first answer keeps it, the second takes it out.
 */
const CookingLine = ({
  assumed,
  divider,
  onAnswer,
}: {
  assumed: MealItem[];
  divider: boolean;
  onAnswer?: (fat: boolean) => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  const grams = Math.round(
    assumed.reduce((total, item) => total + (item.grams ?? item.quantity), 0)
  );

  const kcal = assumed.reduce((total, item) => total + item.kcal, 0);

  const chip = {
    backgroundColor: theme.color.surface,
    borderRadius: theme.radius.pill,
    justifyContent: "center" as const,
    minHeight: 32,
    paddingHorizontal: 12,
  };

  return (
    <View
      style={{
        borderTopColor: theme.color.line,
        borderTopWidth: divider ? StyleSheet.hairlineWidth : 0,
        gap: 10,
        paddingRight: theme.space.lg,
        paddingVertical: 11,
      }}
    >
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: theme.space.sm,
          minHeight: 26,
        }}
      >
        <View
          style={{
            backgroundColor: theme.color.accent,
            borderRadius: 999,
            height: 7,
            width: 7,
          }}
        />
        <View style={{ flex: 1, gap: 1, minWidth: 0 }}>
          <Text style={[theme.text.body, { color: theme.color.ink }]}>
            {t("logging.mealResult.cooking.title")}
          </Text>
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {t("logging.mealResult.cooking.grams", { grams })}
          </Text>
        </View>
        <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>
          {formatCalories(kcal)}
        </Text>
      </View>
      {onAnswer !== undefined && (
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            gap: 6,
            marginLeft: 15,
          }}
        >
          <Tap
            onPress={() => onAnswer(true)}
            hitSlop={6}
            accessibilityLabel={t("logging.mealResult.cooking.yesLabel")}
            style={chip}
          >
            <Text style={[theme.text.meta, { color: theme.color.accentText }]}>
              {t("logging.mealResult.cooking.yes")}
            </Text>
          </Tap>
          <Tap
            onPress={() => onAnswer(false)}
            hitSlop={6}
            accessibilityLabel={t("logging.mealResult.cooking.noLabel")}
            style={chip}
          >
            <Text
              style={[theme.text.meta, { color: theme.color.inkOnSurface }]}
            >
              {t("logging.mealResult.cooking.no")}
            </Text>
          </Tap>
        </View>
      )}
    </View>
  );
};

/**
 * A meal as one sheet, the same after an analysis and in the journal: the
 * headline, then the plate with the lines still to check on top, each with
 * its one-tap answer, so checking the plate is reading it top down.
 */
export const MealResult = ({
  meal,
  thumbnail,
  onSwap,
  onConfirm,
  onResize,
  onRemove,
  onDetach,
  onPin,
  pinned,
  onAdd,
  adding = false,
  onCorrect,
  onTime,
  onMealType,
  onCooking,
  tip,
  onTip,
}: {
  meal: Meal;
  /** Off when the screen already shows the photo above. */
  thumbnail?: boolean;
  onSwap?: (itemId: string, name: string) => void;
  onConfirm?: (itemId: string) => void;
  onResize?: (itemId: string, quantity: number, unit?: string) => void;
  onRemove?: (itemId: string) => void;
  onDetach?: (itemId: string) => void;
  onPin?: (itemId: string) => void;
  /** The items kept as favourite foods. */
  pinned?: ReadonlySet<string>;
  onAdd?: () => void;
  /** True while the food picked in the sheet is on its way to the meal. */
  adding?: boolean;
  onCorrect?: () => void;
  onTime?: (eatenAt: Date) => void;
  onMealType?: (type: MealType) => void;
  onCooking?: (fat: boolean) => void;
  /** The one way to lighten the plate worth showing; it arrives after the plate, when at all. */
  tip?: MealTip;
  onTip?: (tip: MealTip) => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  const card = {
    backgroundColor: theme.color.card,
    borderCurve: "continuous" as const,
    borderRadius: theme.radius.card,
    overflow: "hidden" as const,
    paddingLeft: theme.space.lg,
  };

  // The cooking fat the estimate assumed is one line however many items it
  // takes; the lines nobody could name come first.
  const plate = useMemo(() => {
    const unsure: MealItem[] = [];
    const settled: MealItem[] = [];
    const assumed: MealItem[] = [];

    for (const item of meal.items) {
      if (item.hidden) {
        assumed.push(item);
      } else if (item.confidence < COUNTED_CONFIDENCE) {
        unsure.push(item);
      } else {
        settled.push(item);
      }
    }

    return { assumed, settled, unsure };
  }, [meal.items]);

  const removable =
    plate.unsure.length + plate.settled.length > 1 ? onRemove : undefined;

  const row = (item: MealItem, divider: boolean) => (
    <MealItemRow
      key={item.id}
      item={item}
      divider={divider}
      onSwap={onSwap}
      onConfirm={onConfirm}
      onResize={onResize}
      onRemove={removable}
      onDetach={removable === undefined ? undefined : onDetach}
      onPin={onPin}
      pinned={pinned?.has(item.id)}
    />
  );

  const action = {
    alignItems: "center",
    flexDirection: "row",
    gap: theme.space.sm,
    minHeight: 48,
    paddingRight: theme.space.lg,
  } as const;

  return (
    <View
      style={{
        gap: theme.space.xl,
        paddingHorizontal: theme.space.screen,
        paddingTop: theme.space.sm,
      }}
    >
      <Rise index={0}>
        <MealHeadline
          meal={meal}
          thumbnail={thumbnail}
          onMealType={onMealType}
          onTime={onTime}
        />
      </Rise>

      <Animated.View
        entering={arrive(STAGGER_MS)}
        style={{ gap: theme.space.sm }}
      >
        <Eyebrow style={{ marginLeft: theme.space.lg }}>
          {t("logging.mealResult.onThePlate")}
        </Eyebrow>
        <View style={card}>
          {plate.unsure.map((item, index) => row(item, index > 0))}
          {plate.assumed.length > 0 && (
            <CookingLine
              assumed={plate.assumed}
              divider={plate.unsure.length > 0}
              onAnswer={onCooking}
            />
          )}
          {plate.settled.map((item, index) =>
            row(
              item,
              index > 0 || plate.unsure.length + plate.assumed.length > 0
            )
          )}
          {tip !== undefined && onTip !== undefined && (
            <Tap
              onPress={() => onTip(tip)}
              accessibilityLabel={tip.text}
              style={[
                action,
                {
                  borderTopColor: theme.color.line,
                  borderTopWidth: StyleSheet.hairlineWidth,
                  minHeight: 52,
                  paddingVertical: 11,
                },
              ]}
            >
              <Icon name="sparkles" size={15} color={theme.color.accentText} />
              <Text
                style={[
                  theme.text.label,
                  { color: theme.color.ink, flex: 1, fontWeight: "400" },
                ]}
              >
                {tip.text}
              </Text>
              {tip.deltaKcal !== 0 && (
                <Text
                  style={[theme.text.meta, { color: theme.color.positiveText }]}
                >
                  {`${tip.deltaKcal > 0 ? "+" : "-"}${formatCalories(Math.abs(tip.deltaKcal))}`}
                </Text>
              )}
            </Tap>
          )}
        </View>

        {(onAdd !== undefined || onCorrect !== undefined) && (
          <View style={[card, { marginTop: theme.space.xs }]}>
            {onAdd !== undefined && (
              <Tap
                onPress={onAdd}
                disabled={adding}
                dim={false}
                accessibilityLabel={t("logging.mealResult.addFood")}
                accessibilityState={{ busy: adding }}
                style={action}
              >
                {adding ? (
                  <ActivityIndicator color={theme.color.accentText} />
                ) : (
                  <Icon
                    name="plus"
                    size={15}
                    weight="bold"
                    color={theme.color.accentText}
                  />
                )}
                <Text
                  style={[theme.text.body, { color: theme.color.accentText }]}
                >
                  {t("logging.mealResult.addFood")}
                </Text>
              </Tap>
            )}
            {/* A sentence rewrites the whole meal: the last resort, since a line is corrected on the line. */}
            {onCorrect !== undefined && (
              <Tap
                onPress={onCorrect}
                style={[
                  action,
                  onAdd !== undefined && {
                    borderTopColor: theme.color.line,
                    borderTopWidth: StyleSheet.hairlineWidth,
                  },
                ]}
              >
                <Icon name="pencil" size={15} color={theme.color.accentText} />
                <Text
                  style={[theme.text.body, { color: theme.color.accentText }]}
                >
                  {t("logging.mealResult.correct")}
                </Text>
              </Tap>
            )}
          </View>
        )}
      </Animated.View>
    </View>
  );
};
