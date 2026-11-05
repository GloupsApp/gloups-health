import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { mealTypeForHour, type MealType } from '@gloups/contracts';
import type { LogResult } from '@/store/analysis';
import { useDayStore, todayKey } from '@/store/day';
import { useMealStore } from '@/store/meal';
import { showToast } from '@/components/Toast';
import { formatCalories } from '@/lib/format';

const INTO: Record<MealType, string> = {
  breakfast: 'au petit-déjeuner',
  lunch: 'au déjeuner',
  dinner: 'au dîner',
  snack: 'à la collation',
};

/** Set once the person has been told a meal's moment is read from its content. */
const MOMENT_EXPLAINED_KEY = 'gloups.momentExplained';

/**
 * Says what became of a meal logged without a model, once its screen is gone:
 * toasts sit behind a modal. A logged meal can be taken back from the toast.
 */
export function announceLogged(result: Exclude<LogResult, { status: 'error' }>): void {
  useDayStore.getState().invalidate();
  void useDayStore.getState().load(todayKey());
  if (result.status === 'queued') {
    showToast('Gardé\u00a0: il partira dès que le réseau revient.');
    return;
  }

  const { meal } = result;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  const said = `Ajouté ${INTO[meal.mealType]}, ${formatCalories(meal.totalKcal)}`;
  const undo = {
    label: 'Annuler',
    onPress: () =>
      void useMealStore
        .getState()
        .remove(meal.id)
        .then((done) => {
          if (!done) showToast("Le repas est toujours là, l'annulation n'a pas abouti.");
          useDayStore.getState().invalidate();
          void useDayStore.getState().load(todayKey());
        }),
  };

  // The moment surprises only when the clock would have said another one, and
  // it is explained once.
  if (meal.mealType === mealTypeForHour(new Date(meal.eatenAt).getHours())) {
    showToast(said, undo);
    return;
  }
  void AsyncStorage.getItem(MOMENT_EXPLAINED_KEY)
    .then((seen) => {
      if (seen !== null) {
        showToast(said, undo);
        return;
      }
      showToast(
        `${said}. Rangé d'après ce qu'il contient, pas d'après l'heure\u00a0: touche le moment du repas pour changer.`,
        undo,
      );
      void AsyncStorage.setItem(MOMENT_EXPLAINED_KEY, '1');
    })
    .catch(() => showToast(said, undo));
}
