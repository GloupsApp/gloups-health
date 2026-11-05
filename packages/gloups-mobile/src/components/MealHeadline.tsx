import { Tap } from '@/components/Tap';
import { Text, View } from 'react-native';
import { COUNTED_CONFIDENCE, type Meal } from '@gloups/contracts';
import { router } from 'expo-router';
import { useTheme } from '@/theme/useTheme';
import { formatGrams, formatKcal } from '@/lib/format';
import { MealPhoto } from './MealPhoto';

/**
 * The top of a meal: what it was, and what it costs. The photo is a thumbnail
 * rather than a hero, so the figure people came for is on screen without
 * scrolling; it opens full screen for the times the plate itself is the thing
 * being argued with.
 *
 * What is still unnamed rides underneath as a plus. It is not in the total on
 * purpose: a calorie nobody can name would be a figure the person cannot
 * check, and the line saying so is also the offer to settle it.
 */
export function MealHeadline({ meal }: { meal: Meal }) {
  const theme = useTheme();
  const pending = meal.items.filter((item) => item.confidence < COUNTED_CONFIDENCE);
  const pendingKcal = pending.reduce((total, item) => total + item.kcal, 0);
  const grams = meal.items.reduce((total, item) => total + (item.grams ?? 0), 0);
  const allWeighed = meal.items.every((item) => item.grams !== null);

  return (
    <View style={{ gap: theme.space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.md }}>
        <Tap
          disabled={!meal.hasPhoto}
          dim={false}
          onPress={() =>
            router.push({
              pathname: '/photo/[id]',
              params: { id: meal.id, photos: meal.photos.map((photo) => photo.id).join(',') },
            })
          }
          accessibilityLabel={
            meal.photos.length > 1
              ? `Voir les ${meal.photos.length} photos`
              : 'Voir la photo en grand'
          }
        >
          {/*
            A meal noted in several goes has several photos, and the square
            keeps its place: three of them and a count, rather than a strip
            that would push the title off the line.
          */}
          {meal.photos.length > 1 ? (
            <View style={{ width: 56, height: 56, borderRadius: theme.radius.tile, borderCurve: 'continuous', overflow: 'hidden', flexDirection: 'row', flexWrap: 'wrap' }}>
              {meal.photos.slice(0, meal.photos.length > 4 ? 3 : 4).map((photo) => (
                <MealPhoto key={photo.id} mealId={meal.id} hasPhoto photoId={photo.id} size={28} radius={0} />
              ))}
              {meal.photos.length > 4 && (
                <View style={{ width: 28, height: 28, backgroundColor: theme.color.surface, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={[theme.text.meta, { color: theme.color.inkOnSurface }]}>
                    {`+${meal.photos.length - 3}`}
                  </Text>
                </View>
              )}
            </View>
          ) : (
            <MealPhoto mealId={meal.id} hasPhoto={meal.hasPhoto} title={meal.title} mealType={meal.mealType} mealSource={meal.source} size={56} radius={theme.radius.tile} />
          )}
        </Tap>

        <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
          <Text accessibilityRole="header" style={[theme.text.bodyStrong, { color: theme.color.ink }]}>
            {meal.title}
          </Text>
          {/* A line counted in pieces weighs nothing anyone measured, so the
              plate is heavier than the total and "environ" says so. */}
          {grams > 0 && (
            <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
              {allWeighed ? formatGrams(grams) : `environ ${formatGrams(grams)}`}
            </Text>
          )}
        </View>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: theme.space.sm }}>
        <Text style={[theme.text.figureLarge, { color: theme.color.ink }]}>{formatKcal(meal.totalKcal)}</Text>
        {/* One figure at a time: a bracket beside it is the same thing said
            twice, and "environ" is the word people use for it. A barcode
            meal has declared values, so it says nothing. */}
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {meal.kcalLow === meal.kcalHigh ? 'calories' : 'calories environ'}
        </Text>
      </View>

      {pending.length > 0 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 7, height: 7, borderRadius: 999, backgroundColor: theme.color.accent }} />
          <Text style={[theme.text.caption, { flex: 1, color: theme.color.inkSecondary }]}>
            {pending.length === 1
              ? `Dont ${pendingKcal}\u00a0cal à vérifier\u00a0: ${pending[0].name.toLowerCase()}`
              : `Dont ${pendingKcal}\u00a0cal à vérifier, sur ${pending.length} lignes`}
          </Text>
        </View>
      )}
    </View>
  );
}
