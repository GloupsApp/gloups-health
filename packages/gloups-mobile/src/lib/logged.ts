import { mealTypeForHour } from "@gloups/contracts";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Haptics from "expo-haptics";

import { showToast } from "@/components/toast";
import { t } from "@/i18n";
import { formatCalories } from "@/lib/format";
import type { LogResult } from "@/store/analysis";
import { useDayStore, todayKey } from "@/store/day";
import { useMealStore } from "@/store/meal";

/** Set once the person has been told a meal's moment is read from its content. */
const MOMENT_EXPLAINED_KEY = "gloups.momentExplained";

/**
 * Says what became of a meal logged without a model, once its screen is gone:
 * toasts sit behind a modal. A logged meal can be taken back from the toast.
 */
export function announceLogged(
  result: Exclude<LogResult, { status: "error" }>
): void {
  useDayStore.getState().invalidate();
  void useDayStore.getState().load(todayKey());

  if (result.status === "queued") {
    showToast(t("logging.logged.queued"));

    return;
  }

  const { meal } = result;
  void Haptics.notificationAsync(
    Haptics.NotificationFeedbackType.Success
  ).catch(() => {});

  const said = t(`logging.logged.added.${meal.mealType}`, {
    calories: formatCalories(meal.totalKcal),
  });

  const undo = {
    label: t("logging.logged.undo"),
    onPress: () =>
      void useMealStore
        .getState()
        .remove(meal.id)
        .then((done) => {
          if (!done) {
            showToast(t("logging.logged.undoFailed"));
          }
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

      showToast(t("logging.logged.momentExplained", { said }), undo);
      void AsyncStorage.setItem(MOMENT_EXPLAINED_KEY, "1").catch(() => {});
    })
    .catch(() => showToast(said, undo));
}
