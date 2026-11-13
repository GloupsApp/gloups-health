import type { PlannedMeal } from "@gloups/contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";

import { BottomSheet } from "@/components/BottomSheet";
import { Button } from "@/components/Button";
import { DishArt } from "@/components/DishArt";
import { Eyebrow } from "@/components/Eyebrow";
import { Icon } from "@/components/Icon";
import { Tap } from "@/components/Tap";
import { useLocale } from "@/i18n/format";
import { formatGrams, formatKcal, formatMealType } from "@/lib/format";
import { MACROS } from "@/lib/macros";
import { dayName, plateWeight } from "@/lib/planned";
import { useTheme } from "@/theme/useTheme";

/**
 * What a planned meal can become: eaten, or nothing. Cooking it logs the
 * figures it was planned on, which is the whole point of having decided.
 */
export function PlannedSheet({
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
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const locale = useLocale();
  const [logging, setLogging] = useState(false);
  const weight = plateWeight(meal?.ingredients ?? []);
  const card = {
    backgroundColor: theme.color.card,
    borderRadius: theme.radius.card,
    borderCurve: "continuous",
    overflow: "hidden",
  } as const;
  const line = {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.color.line,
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
                height: 132,
                borderRadius: theme.radius.card,
                borderCurve: "continuous",
                backgroundColor: theme.color.surface,
                alignItems: "center",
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
                  meal: formatMealType(meal.mealType),
                  mealLower: formatMealType(meal.mealType).toLowerCase(),
                  day: dayName(
                    new Date(`${meal.date}T12:00:00`),
                    "long",
                    locale
                  ),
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
                    macro: macro.label,
                    grams: Math.round(meal[`${macro.key}G`]),
                  })}
                  style={{ flex: 1, alignItems: "center" }}
                >
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.6}
                    style={[
                      theme.text.figure,
                      {
                        fontSize: 17,
                        lineHeight: 22,
                        color: theme.color[`${macro.key}Text`],
                      },
                    ]}
                  >
                    {`${Math.round(meal[`${macro.key}G`])}\u00a0g`}
                  </Text>
                  <Text
                    maxFontSizeMultiplier={1.3}
                    style={[
                      theme.text.caption,
                      { fontSize: 12, color: theme.color.inkSecondary },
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
                    flexDirection: "row",
                    alignItems: "baseline",
                    justifyContent: "space-between",
                    gap: 10,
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
                          flexDirection: "row",
                          alignItems: "center",
                          gap: theme.space.md,
                          minHeight: 44,
                          paddingVertical: theme.space.sm,
                          marginLeft: theme.space.lg,
                          paddingRight: theme.space.lg,
                        },
                        index > 0 && line,
                      ]}
                    >
                      <Text
                        style={[
                          theme.text.body,
                          { flex: 1, color: theme.color.ink },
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
                          minHeight: 44,
                          justifyContent: "center",
                          marginLeft: theme.space.lg,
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
                          paddingVertical: 10,
                          marginLeft: theme.space.lg,
                          paddingRight: theme.space.lg,
                        },
                        index > 0 && line,
                      ]}
                    >
                      <Text
                        style={[
                          theme.text.body,
                          theme.font.rounded,
                          { minWidth: 18, color: theme.color.accentText },
                        ]}
                      >
                        {index + 1}
                      </Text>
                      <Text
                        style={[
                          theme.text.body,
                          { flex: 1, color: theme.color.ink },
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
              flexDirection: "row",
              alignItems: "center",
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
                    { text: t("common.cancel"), style: "cancel" },
                    {
                      text: t("planning.plannedSheet.removeAlert.remove"),
                      style: "destructive",
                      onPress: onRemove,
                    },
                  ]
                )
              }
              accessibilityLabel={t("planning.plannedSheet.removeA11y")}
              style={{
                width: 50,
                height: 50,
                borderRadius: 25,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: theme.color.surface,
              }}
            >
              <Icon name="trash" size={19} color={theme.color.danger} />
            </Tap>
          </View>
        </>
      )}
    </BottomSheet>
  );
}
