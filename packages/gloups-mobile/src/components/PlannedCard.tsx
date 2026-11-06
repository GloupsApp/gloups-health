import { Tap } from '@/components/Tap';
import { Text, View } from 'react-native';
import type { PlannedMeal } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { formatKcal, formatMealType } from '@/lib/format';
import { DishArt } from '@/components/DishArt';
import { Icon } from '@/components/Icon';

/**
 * A meal decided but not eaten, as a row of a grouped list. Its drawing is
 * faded and its figure grey, because the day it describes has not happened:
 * the figure is a promise, not a measure.
 */
export function PlannedCard({
  meal,
  hour,
  usual = false,
  onPress,
}: {
  meal: Pick<PlannedMeal, 'title' | 'mealType' | 'totalKcal'> & { batchId?: string | null };
  /** When it is usually eaten, so the row sits in the day like the others. */
  hour?: string;
  /** The meal eaten every day at this moment, which one tap adds as it is. */
  usual?: boolean;
  onPress?: () => void;
}) {
  const theme = useTheme();

  return (
    <Tap
      onPress={onPress}
      disabled={onPress === undefined}
      // A row shown only to be read is inert, not unavailable, and keeps its colours.
      dim={false}
      accessibilityLabel={
        usual
          ? `Ajouter ${meal.mealType === 'snack' ? 'ta collation habituelle' : `ton ${formatMealType(meal.mealType).toLowerCase()} habituel`}, ${meal.title}, ${formatKcal(meal.totalKcal)} calories`
          : `${formatMealType(meal.mealType)} ${meal.mealType === 'snack' ? 'prévue' : 'prévu'}, ${meal.title}, ${formatKcal(meal.totalKcal)} calories`
      }
      style={{
        minHeight: 64,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        backgroundColor: theme.color.card,
        paddingVertical: 10,
        paddingLeft: theme.space.lg,
        paddingRight: theme.space.md,
      }}
    >
      <View style={{ opacity: 0.55 }}>
        <DishArt title={meal.title} mealType={meal.mealType} size={44} radius={10} />
      </View>

      <View style={{ flex: 1, gap: 1 }}>
        <Text numberOfLines={2} style={[theme.text.bodyStrong, { color: theme.color.ink }]}>
          {meal.title}
        </Text>
        <Text numberOfLines={2} style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {usual
            ? // A usual snack is only offered after dinner, where it is the dessert.
              `${meal.mealType === 'snack' ? 'Collation habituelle en dessert' : `${formatMealType(meal.mealType)} habituel`} · touche pour l'ajouter`
            : `${formatMealType(meal.mealType)} ${meal.mealType === 'snack' ? 'prévue' : 'prévu'}${meal.batchId ? ' · boîte du batch' : ''}${hour === undefined ? '' : ` · vers ${hour}`}`}
        </Text>
      </View>

      <Text style={[theme.text.body, { fontSize: 15, color: theme.color.inkSecondary }]}>
        {`${formatKcal(meal.totalKcal)}\u00a0cal`}
      </Text>

      {onPress !== undefined &&
        (usual ? (
          <Icon name="plus" size={15} weight="bold" color={theme.color.accentText} />
        ) : (
          <Icon name="chevron" size={13} weight="bold" color={theme.color.inkTertiary} />
        ))}
    </Tap>
  );
}
