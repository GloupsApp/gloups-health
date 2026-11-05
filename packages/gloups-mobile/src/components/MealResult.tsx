import { Tap } from '@/components/Tap';
import Animated from 'react-native-reanimated';
import { Rise } from '@/components/Rise';
import { arrive, STAGGER_MS } from '@/theme/motion';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import type { Meal, MealTip, MealType } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { MACROS } from '@/lib/macros';
import { Icon } from '@/components/Icon';
import { MealHeadline } from './MealHeadline';
import { MealMoment } from './MealMoment';
import { MealItemRow } from './MealItemRow';
import { MealChecks } from './MealChecks';
import { MealTips } from './MealTips';

/**
 * What came back from an analysis, in the order a person reads it: the figure
 * and the thumbnail first, which moment of the day it was filed under, the
 * macros, then what is still being asked, what could lighten it, then the
 * plate line by line.
 */
export function MealResult({
  meal,
  onSwap,
  onConfirm,
  onResize,
  onRemove,
  onAdd,
  adding = false,
  onTime,
  onMealType,
  onCooking,
  tips = [],
  onTip,
}: {
  meal: Meal;
  onSwap?: (itemId: string, name: string) => void;
  onConfirm?: (itemId: string) => void;
  onResize?: (itemId: string, quantity: number, unit?: string) => void;
  onRemove?: (itemId: string) => void;
  onAdd?: () => void;
  /** True while the food picked in the sheet is on its way to the meal. */
  adding?: boolean;
  onTime?: (eatenAt: Date) => void;
  onMealType?: (type: MealType) => void;
  onCooking?: (fat: boolean) => void;
  /** Ways to lighten the plate; they arrive after it, when they arrive at all. */
  tips?: MealTip[];
  onTip?: (tip: MealTip) => void;
}) {
  const theme = useTheme();
  const card = { backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous' as const };

  return (
    <View style={{ paddingHorizontal: theme.space.screen, paddingTop: theme.space.sm, gap: theme.space.xl }}>
      <Rise index={0}>
        <View style={{ gap: theme.space.md }}>
          <MealHeadline meal={meal} />
          <MealMoment meal={meal} onMealType={onMealType} onTime={onTime} />
        </View>
      </Rise>

      {/* Each bar is the macro's share of the meal's calories; fibre has no honest one. */}
      <Animated.View entering={arrive(STAGGER_MS)} style={[card, { flexDirection: 'row', gap: theme.space.md, paddingHorizontal: theme.space.lg, paddingVertical: theme.space.md }]}>
        {MACROS.map((macro) => {
          const grams = meal[`${macro.key}G`];
          const share = macro.kcalPerG === null || meal.totalKcal <= 0 ? null : Math.min(1, (grams * macro.kcalPerG) / meal.totalKcal);

          return (
            <View key={macro.key} style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text numberOfLines={1} adjustsFontSizeToFit style={[theme.text.caption, { fontSize: 12, color: theme.color[`${macro.key}Text`] }]}>
                {macro.label}
              </Text>
              <Text style={[theme.text.label, { color: theme.color.ink }]}>{`${Math.round(grams)}\u00a0g`}</Text>
              {share !== null && (
                <View style={{ height: 4, borderRadius: 2, backgroundColor: theme.color.track, overflow: 'hidden' }}>
                  <View style={{ width: `${Math.round(share * 100)}%`, height: 4, backgroundColor: theme.color[macro.key] }} />
                </View>
              )}
            </View>
          );
        })}
      </Animated.View>

      <Rise index={2}>
        <MealChecks meal={meal} onCooking={onCooking} />
      </Rise>

      {onTip !== undefined && tips.length > 0 && (
        <Rise index={0}>
          <MealTips tips={tips} onTip={onTip} />
        </Rise>
      )}

      <Animated.View entering={arrive(3 * STAGGER_MS)} style={[card, { paddingLeft: theme.space.lg, overflow: 'hidden' }]}>
        {meal.items.map((item, index) => (
          <MealItemRow
            key={item.id}
            item={item}
            divider={index > 0}
            onSwap={onSwap}
            onConfirm={onConfirm}
            onResize={onResize}
            onRemove={meal.items.length > 1 ? onRemove : undefined}
          />
        ))}

        {onAdd !== undefined && (
          <Tap
            onPress={onAdd}
            disabled={adding}
            dim={false}
            accessibilityLabel="Ajouter un aliment"
            accessibilityState={{ busy: adding }}
            style={{
              minHeight: 48,
              flexDirection: 'row',
              alignItems: 'center',
              gap: theme.space.sm,
              paddingRight: theme.space.lg,
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: theme.color.line,
            }}
          >
            {adding ? (
              <ActivityIndicator color={theme.color.accentText} />
            ) : (
              <Icon name="plus" size={15} weight="bold" color={theme.color.accentText} />
            )}
            <Text style={[theme.text.body, { color: theme.color.accentText }]}>Ajouter un aliment</Text>
          </Tap>
        )}
      </Animated.View>
    </View>
  );
}
