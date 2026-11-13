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

/** A haptic or a remembered flag is a nicety: when it fails, the meal is still logged. */
const ignoreFailure = (): void => {
  // Nothing to undo: the person is told about the meal either way.
};

type UndoAction = NonNullable<Parameters<typeof showToast>[1]>;

/** Takes the meal back, and says so when the server would not. */
const takeBack = async (mealId: string): Promise<void> => {
  const done = await useMealStore.getState().remove(mealId);

  if (!done) {
    showToast(t("logging.logged.undoFailed"));
  }

  useDayStore.getState().invalidate();
  void useDayStore.getState().load(todayKey());
};

/** Explains the moment once, then says only what was logged. */
const announceMoment = async (
  said: string,
  undo: UndoAction
): Promise<void> => {
  try {
    const seen = await AsyncStorage.getItem(MOMENT_EXPLAINED_KEY);

    if (seen !== null) {
      showToast(said, undo);

      return;
    }

    showToast(t("logging.logged.momentExplained", { said }), undo);
    void AsyncStorage.setItem(MOMENT_EXPLAINED_KEY, "1").catch(ignoreFailure);
  } catch {
    showToast(said, undo);
  }
};

/**
 * Says what became of a meal logged without a model, once its screen is gone:
 * toasts sit behind a modal. A logged meal can be taken back from the toast.
 */
export const announceLogged = (
  result: Exclude<LogResult, { status: "error" }>
): void => {
  useDayStore.getState().invalidate();
  void useDayStore.getState().load(todayKey());

  if (result.status === "queued") {
    showToast(t("logging.logged.queued"));

    return;
  }

  const { meal } = result;
  void Haptics.notificationAsync(
    Haptics.NotificationFeedbackType.Success
  ).catch(ignoreFailure);

  const said = t(`logging.logged.added.${meal.mealType}`, {
    calories: formatCalories(meal.totalKcal),
  });

  const undo: UndoAction = {
    label: t("logging.logged.undo"),
    onPress: () => {
      void takeBack(meal.id);
    },
  };

  // The moment surprises only when the clock would have said another one, and
  // it is explained once.
  if (meal.mealType === mealTypeForHour(new Date(meal.eatenAt).getHours())) {
    showToast(said, undo);

    return;
  }

  void announceMoment(said, undo);
};
