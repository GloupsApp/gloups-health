import { View } from 'react-native';
import type { Meal } from '@gloups/contracts';
import { useTheme } from '@/theme/useTheme';
import { Eyebrow } from '@/components/Eyebrow';
import { CookingQuestion } from './MealQuestions';

/**
 * What a meal still wants to be told: the cooking, which moves the most
 * calories of anything a photo cannot see. Lines nobody can name are marked on
 * the headline and on their own row, so they are not said a third time here.
 *
 * Anything rarer than that is said to the coach in a sentence, which rewrites
 * the meal: a question asked on every plate costs more than it earns.
 */
export function MealChecks({
  meal,
  onCooking,
}: {
  meal: Meal;
  onCooking?: (fat: boolean) => void;
}) {
  const theme = useTheme();
  if (onCooking === undefined || !meal.items.some((item) => item.hidden)) return null;

  return (
    <View style={{ gap: theme.space.sm }}>
      <Eyebrow style={{ marginLeft: theme.space.lg }}>À vérifier</Eyebrow>
      <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, borderCurve: 'continuous', padding: theme.space.lg, gap: theme.space.md }}>
        <CookingQuestion meal={meal} onAnswer={onCooking} />
      </View>
    </View>
  );
}
