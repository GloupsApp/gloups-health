import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BottomSheet } from '@/components/BottomSheet';
import { Button } from '@/components/Button';
import { Eyebrow } from '@/components/Eyebrow';
import { Icon } from '@/components/Icon';
import { Tap } from '@/components/Tap';
import type { PlannedMeal } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { formatGrams, formatKcal, formatMealType } from '@/lib/format';
import { plateWeight } from '@/lib/planned';
import { MACROS } from '@/lib/macros';
import { DishArt } from '@/components/DishArt';

const DAY = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric' });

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
  const [logging, setLogging] = useState(false);
  const weight = plateWeight(meal?.ingredients ?? []);
  const card = { backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', overflow: 'hidden' } as const;
  const line = { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.color.line } as const;

  return (
    <BottomSheet visible={meal !== null} onClose={onClose} onDismiss={onDismiss} background={theme.color.background} title={meal?.title}>
      {meal !== null && (
        <>
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: theme.space.lg }}>
            <View style={{ height: 132, borderRadius: theme.radius.card, borderCurve: 'continuous', backgroundColor: theme.color.surface, alignItems: 'center', justifyContent: 'center' }}>
              <DishArt title={meal.title} mealType={meal.mealType} size={124} radius={theme.radius.card} />
            </View>

            <View style={{ gap: theme.space.xxs }}>
              <Text style={[theme.text.meta, { color: theme.color.inkSecondary }]}>
                {`${formatMealType(meal.mealType)} prévu · ${DAY.format(new Date(`${meal.date}T12:00:00`))}`}
              </Text>
              {meal.description !== null && (
                <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>{meal.description}</Text>
              )}
              <Text style={[theme.text.meta, { color: theme.color.inkSecondary }]}>
                {meal.minutes === null ? `${formatKcal(meal.totalKcal)}\u00a0cal par part` : `${formatKcal(meal.totalKcal)}\u00a0cal par part · ${meal.minutes}\u00a0min`}
              </Text>
            </View>

            <View style={[card, { flexDirection: 'row', paddingVertical: theme.space.md }]}>
              {MACROS.map((macro) => (
                <View
                  key={macro.key}
                  accessible
                  accessibilityLabel={`${macro.label}, ${Math.round(meal[`${macro.key}G`])} grammes`}
                  style={{ flex: 1, alignItems: 'center' }}
                >
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[theme.text.figure, { fontSize: 17, lineHeight: 22, color: theme.color[`${macro.key}Text`] }]}>
                    {`${Math.round(meal[`${macro.key}G`])}\u00a0g`}
                  </Text>
                  <Text maxFontSizeMultiplier={1.3} style={[theme.text.caption, { fontSize: 12, color: theme.color.inkSecondary }]}>
                    {macro.label}
                  </Text>
                </View>
              ))}
            </View>

            {meal.note !== null && (
              <View style={[card, { paddingHorizontal: theme.space.lg, paddingVertical: theme.space.md }]}>
                <Text style={[theme.text.body, { color: theme.color.ink }]}>{meal.note}</Text>
              </View>
            )}

            {meal.ingredients.length > 0 && (
              <View style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, paddingHorizontal: theme.space.lg }}>
                  <Eyebrow>Ce qu&apos;il faut</Eyebrow>
                  {weight.grams > 0 && (
                    <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
                      {weight.exact ? formatGrams(weight.grams) : `~ ${formatGrams(weight.grams)}`}
                    </Text>
                  )}
                </View>
                <View style={card}>
                  {meal.ingredients.map((ingredient, index) => (
                    <View
                      key={ingredient.name}
                      style={[
                        { flexDirection: 'row', alignItems: 'center', gap: theme.space.md, minHeight: 44, paddingVertical: theme.space.sm, marginLeft: theme.space.lg, paddingRight: theme.space.lg },
                        index > 0 && line,
                      ]}
                    >
                      <Text style={[theme.text.body, { flex: 1, color: theme.color.ink }]}>{ingredient.name}</Text>
                      {ingredient.quantity !== null && (
                        <Text style={[theme.text.body, { color: theme.color.inkSecondary }]}>{ingredient.quantity}</Text>
                      )}
                    </View>
                  ))}
                  {onShop !== undefined && (
                    <Tap onPress={onShop} accessibilityLabel="Ajouter aux courses" style={[{ minHeight: 44, justifyContent: 'center', marginLeft: theme.space.lg }, line]}>
                      <Text style={[theme.text.body, { color: theme.color.accentText }]}>Ajouter aux courses</Text>
                    </Tap>
                  )}
                </View>
              </View>
            )}

            {meal.steps.length > 0 && (
              <View style={{ gap: 6 }}>
                <Eyebrow style={{ paddingHorizontal: theme.space.lg }}>
                  {`La recette · ${meal.steps.length} ${meal.steps.length === 1 ? 'étape' : 'étapes'}`}
                </Eyebrow>
                <View style={card}>
                  {meal.steps.map((step, index) => (
                    <View
                      key={step}
                      style={[{ flexDirection: 'row', gap: theme.space.md, paddingVertical: 10, marginLeft: theme.space.lg, paddingRight: theme.space.lg }, index > 0 && line]}
                    >
                      <Text style={[theme.text.body, theme.font.rounded, { minWidth: 18, color: theme.color.accentText }]}>{index + 1}</Text>
                      <Text style={[theme.text.body, { flex: 1, color: theme.color.ink }]}>{step}</Text>
                    </View>
                  ))}
                </View>
              </View>
            )}
          </ScrollView>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.xs }}>
            <Button
              label="Je l'ai mangé"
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
              <Button label="Changer" accessibilityLabel="Changer ce repas" variant="ghost" onPress={onChange} style={{ paddingHorizontal: theme.space.lg }} />
            )}
            <Tap
              onPress={() =>
                Alert.alert('Retirer ce repas\u202f?', `${meal.title} quitte ton programme. Ta liste de courses reste telle quelle.`, [
                  { text: 'Annuler', style: 'cancel' },
                  { text: 'Retirer', style: 'destructive', onPress: onRemove },
                ])
              }
              accessibilityLabel="Retirer ce repas prévu"
              style={{ width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.surface }}
            >
              <Icon name="trash" size={19} color={theme.color.danger} />
            </Tap>
          </View>
        </>
      )}
    </BottomSheet>
  );
}
