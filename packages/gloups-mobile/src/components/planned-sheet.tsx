import type { PlannedMeal } from "@gloups/contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";

import { BottomSheet } from "@/components/bottom-sheet";
import { Button } from "@/components/button";
import { DishArt } from "@/components/dish-art";
import { Eyebrow } from "@/components/eyebrow";
import { Icon } from "@/components/icon";
import { Tap } from "@/components/tap";
import { useLocale } from "@/i18n/format";
import { formatGrams, formatKcal, formatMealType } from "@/lib/format";
import { MACROS } from "@/lib/macros";
import { dayName, plateWeight } from "@/lib/planned";
import { useTheme } from "@/theme/use-theme";

/**
 * What a planned meal can become: eaten, or nothing. Cooking it logs the
 * figures it was planned on, which is the whole point of having decided.
 */
export const PlannedSheet = ({
  meal,
  onClose,
  onEaten,
  onRemove,
  onChange,
  onDismiss,
  onShop,
}: {
  meal: PlannedMeal | null;
  onClose: () => void;
  onEaten: () => void;
  onRemove: () => void;
  /** Another meal in the same slot: an idea or one eaten often. */
  onChange?: () => void;
  onDismiss?: () => void;
  /** Puts what it needs on the shopping list. */
  onShop?: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const locale = useLocale();
  const [logging, setLogging] = useState(false);
  const weight = plateWeight(meal?.ingredients ?? []);

  const card = {
    backgroundColor: theme.color.card,
    borderCurve: "continuous",
    borderRadius: theme.radius.card,
    overflow: "hidden",
  } as const;

  const line = {
    borderTopColor: theme.color.line,
    borderTopWidth: StyleSheet.hairlineWidth,
  } as const;

  return (
    <BottomSheet
      visible={meal !== null}
      onClose={onClose}
      onDismiss={onDismiss}
      background={theme.color.background}
      title={meal?.title}
    >
      {meal !== null && (
        <>
          <ScrollView
            style={{ flexShrink: 1 }}
            contentContainerStyle={{ gap: theme.space.lg }}
          >
            <View
              style={{
                alignItems: "center",
                backgroundColor: theme.color.surface,
                borderCurve: "continuous",
                borderRadius: theme.radius.card,
                height: 132,
                justifyContent: "center",
              }}
            >
              <DishArt
                title={meal.title}
                mealType={meal.mealType}
                size={124}
                radius={theme.radius.card}
              />
            </View>

            <View style={{ gap: theme.space.xxs }}>
              <Text
                style={[theme.text.meta, { color: theme.color.inkSecondary }]}
              >
                {t("planning.plannedSheet.plannedOn", {
                  day: dayName(
                    new Date(`${meal.date}T12:00:00`),
                    "long",
                    locale
                  ),
                  meal: formatMealType(meal.mealType),
                  mealLower: formatMealType(meal.mealType).toLowerCase(),
                })}
              </Text>
              {meal.description !== null && (
                <Text
                  style={[theme.text.body, { color: theme.color.inkSecondary }]}
                >
                  {meal.description}
                </Text>
              )}
              <Text
                style={[theme.text.meta, { color: theme.color.inkSecondary }]}
              >
                {meal.minutes === null
                  ? t("planning.plannedSheet.perServing", {
                      kcal: formatKcal(meal.totalKcal),
                    })
                  : t("planning.plannedSheet.perServingMinutes", {
                      kcal: formatKcal(meal.totalKcal),
                      minutes: meal.minutes,
                    })}
              </Text>
            </View>

            <View
              style={[
                card,
                { flexDirection: "row", paddingVertical: theme.space.md },
              ]}
            >
              {MACROS.map((macro) => (
                <View
                  key={macro.key}
                  accessible
                  accessibilityLabel={t("planning.macroA11y", {
                    grams: Math.round(meal[`${macro.key}G`]),
                    macro: macro.label,
                  })}
                  style={{ alignItems: "center", flex: 1 }}
                >
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.6}
                    style={[
                      theme.text.figure,
                      {
                        color: theme.color[`${macro.key}Text`],
                        fontSize: 17,
                        lineHeight: 22,
                      },
                    ]}
                  >
                    {`${Math.round(meal[`${macro.key}G`])}\u00A0g`}
                  </Text>
                  <Text
                    maxFontSizeMultiplier={1.3}
                    style={[
                      theme.text.caption,
                      { color: theme.color.inkSecondary, fontSize: 12 },
                    ]}
                  >
                    {macro.label}
                  </Text>
                </View>
              ))}
            </View>

            {meal.note !== null && (
              <View
                style={[
                  card,
                  {
                    paddingHorizontal: theme.space.lg,
                    paddingVertical: theme.space.md,
                  },
                ]}
              >
                <Text style={[theme.text.body, { color: theme.color.ink }]}>
                  {meal.note}
                </Text>
              </View>
            )}

            {meal.ingredients.length > 0 && (
              <View style={{ gap: 6 }}>
                <View
                  style={{
                    alignItems: "baseline",
                    flexDirection: "row",
                    gap: 10,
                    justifyContent: "space-between",
                    paddingHorizontal: theme.space.lg,
                  }}
                >
                  <Eyebrow>{t("planning.plannedSheet.whatYouNeed")}</Eyebrow>
                  {weight.grams > 0 && (
                    <Text
                      style={[
                        theme.text.caption,
                        { color: theme.color.inkSecondary },
                      ]}
                    >
                      {weight.exact
                        ? formatGrams(weight.grams)
                        : `~ ${formatGrams(weight.grams)}`}
                    </Text>
                  )}
                </View>
                <View style={card}>
                  {meal.ingredients.map((ingredient, index) => (
                    <View
                      key={ingredient.name}
                      style={[
                        {
                          alignItems: "center",
                          flexDirection: "row",
                          gap: theme.space.md,
                          marginLeft: theme.space.lg,
                          minHeight: 44,
                          paddingRight: theme.space.lg,
                          paddingVertical: theme.space.sm,
                        },
                        index > 0 && line,
                      ]}
                    >
                      <Text
                        style={[
                          theme.text.body,
                          { color: theme.color.ink, flex: 1 },
                        ]}
                      >
                        {ingredient.name}
                      </Text>
                      {ingredient.quantity !== null && (
                        <Text
                          style={[
                            theme.text.body,
                            { color: theme.color.inkSecondary },
                          ]}
                        >
                          {ingredient.quantity}
                        </Text>
                      )}
                    </View>
                  ))}
                  {onShop !== undefined && (
                    <Tap
                      onPress={onShop}
                      accessibilityLabel={t(
                        "planning.plannedSheet.addToGroceries"
                      )}
                      style={[
                        {
                          justifyContent: "center",
                          marginLeft: theme.space.lg,
                          minHeight: 44,
                        },
                        line,
                      ]}
                    >
                      <Text
                        style={[
                          theme.text.body,
                          { color: theme.color.accentText },
                        ]}
                      >
                        {t("planning.plannedSheet.addToGroceries")}
                      </Text>
                    </Tap>
                  )}
                </View>
              </View>
            )}

            {meal.steps.length > 0 && (
              <View style={{ gap: 6 }}>
                <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>
                  {t("planning.plannedSheet.recipe", {
                    count: meal.steps.length,
                  })}
                </Eyebrow>
                <View style={card}>
                  {meal.steps.map((step, index) => (
                    <View
                      key={step}
                      style={[
                        {
                          flexDirection: "row",
                          gap: theme.space.md,
                          marginLeft: theme.space.lg,
                          paddingRight: theme.space.lg,
                          paddingVertical: 10,
                        },
                        index > 0 && line,
                      ]}
                    >
                      <Text
                        style={[
                          theme.text.body,
                          theme.font.rounded,
                          { color: theme.color.accentText, minWidth: 18 },
                        ]}
                      >
                        {index + 1}
                      </Text>
                      <Text
                        style={[
                          theme.text.body,
                          { color: theme.color.ink, flex: 1 },
                        ]}
                      >
                        {step}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            )}
          </ScrollView>

          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              gap: theme.space.xs,
            }}
          >
            <Button
              label={t("planning.plannedSheet.ate")}
              icon="check"
              loading={logging}
              onPress={() => {
                // The request outlives the sheet by a moment, and an impatient
                // second tap logged the meal twice.
                setLogging(true);
                onEaten();
              }}
              style={{ flex: 1 }}
            />
            {onChange !== undefined && (
              <Button
                label={t("planning.plannedSheet.change")}
                accessibilityLabel={t("planning.plannedSheet.changeA11y")}
                variant="ghost"
                onPress={onChange}
                style={{ paddingHorizontal: theme.space.lg }}
              />
            )}
            <Tap
              onPress={() =>
                Alert.alert(
                  t("planning.plannedSheet.removeAlert.title"),
                  t("planning.plannedSheet.removeAlert.message", {
                    title: meal.title,
                  }),
                  [
                    { style: "cancel", text: t("common.cancel") },
                    {
                      onPress: onRemove,
                      style: "destructive",
                      text: t("planning.plannedSheet.removeAlert.remove"),
                    },
                  ]
                )
              }
              accessibilityLabel={t("planning.plannedSheet.removeA11y")}
              style={{
                alignItems: "center",
                backgroundColor: theme.color.surface,
                borderRadius: 25,
                height: 50,
                justifyContent: "center",
                width: 50,
              }}
            >
              <Icon name="trash" size={19} color={theme.color.danger} />
            </Tap>
          </View>
        </>
      )}
    </BottomSheet>
  );
};
