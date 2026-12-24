import AsyncStorage from "@react-native-async-storage/async-storage";
import { router } from "expo-router";
import type { StoreApi } from "zustand";

import { purchasesChangeHands } from "@/billing/purchases";
import { removeCatalog } from "@/catalog/offline";
import { useCompact } from "@/components/today/header";
import { forgetAllMealsInHealth } from "@/health/sync";
import { t } from "@/i18n";
import { clearWidget } from "@/lib/widget";
import { clearReminders } from "@/notify/reminders";
import { clear as clearQueue, pending } from "@/queue/pending";
import {
  asyncStorageQueue,
  removeCameraPhotos,
  removePhotos,
} from "@/queue/store";
import { useAnalysisStore } from "@/store/analysis";
import { useBatchStore } from "@/store/batch";
import { stopCoachAnswer, useCoachStore } from "@/store/coach";
import { useDayStore } from "@/store/day";
import { useFavoritesStore } from "@/store/favorites";
import { useHabitsStore } from "@/store/habits";
import { useHistoryStore, useMealSearchStore } from "@/store/history";
import { useIdeasStore } from "@/store/ideas";
import { forgetSavedKitchen, useMeStore } from "@/store/me";
import { useMealStore } from "@/store/meal";
import { usePlannedStore } from "@/store/planned";
import { useProductStore } from "@/store/product";
import { useProductSearchStore } from "@/store/product-search";
import { useProgressStore } from "@/store/progress";
import { useScanSessionStore } from "@/store/scan-session";
import { useShoppingStore } from "@/store/shopping";
import { useWeekStore } from "@/store/week";
import { useWeightsStore } from "@/store/weights";

import { signOutOfServer } from "./auth";
import { apiFetch, signedOutOnPurpose } from "./client";
import { forgetGoogleAccount } from "./native-sign-in";
import { forgetSession } from "./session";

/** The erase never reached the server: nothing was deleted, here or there. */
export class ForgetError extends Error {
  readonly trouble: "network" | "server";

  constructor(trouble: "network" | "server") {
    super(
      t(
        trouble === "network"
          ? "account.forget.network"
          : "account.forget.server"
      )
    );
    this.name = "ForgetError";
    this.trouble = trouble;
  }
}

/** One store back to the state it had at launch. */
const reset = <State>(store: StoreApi<State>): void => {
  store.setState(store.getInitialState(), true);
};

/** Every store back to the state it had at launch, so no screen shows the old account. */
const STORES: readonly (() => void)[] = [
  () => {
    // Cuts the analysis still streaming, so it never writes into the next account.
    useAnalysisStore.getState().reset();
    reset(useAnalysisStore);
  },
  () => reset(useBatchStore),
  () => {
    stopCoachAnswer();
    reset(useCoachStore);
  },
  () => useCompact.setState(false, true),
  () => {
    // A day read still on its way lands in no one's summary.
    useDayStore.getState().invalidate();
    reset(useDayStore);
  },
  () => reset(useFavoritesStore),
  () => reset(useHabitsStore),
  () => reset(useHistoryStore),
  () => reset(useMealSearchStore),
  () => reset(useIdeasStore),
  () => reset(useMealStore),
  () => {
    forgetSavedKitchen();
    reset(useMeStore);
  },
  () => reset(usePlannedStore),
  () => reset(useProductStore),
  () => reset(useProductSearchStore),
  () => reset(useProgressStore),
  () => reset(useScanSessionStore),
  () => reset(useShoppingStore),
  () => reset(useWeekStore),
  () => reset(useWeightsStore),
];

/** Another account takes over this phone: nothing of the previous one may show. */
export const resetStores = (): void => {
  for (const resetStore of STORES) {
    resetStore();
  }
};

/** A clean-up step whose failure must not stop the ones after it. */
const bestEffort = async (step: Promise<void>): Promise<void> => {
  await step.catch(() => {
    // Whatever this step leaves behind, the next account never reads it.
  });
};

/** What a phone keeps whoever signs in: the downloaded catalogue and the language chosen. */
const DEVICE_KEY = /^gloups\.(?:catalog\.|language$)/u;

/** Every key an account left in storage, and only those. */
const clearAccountKeys = async (): Promise<void> => {
  const keys = await AsyncStorage.getAllKeys();

  await AsyncStorage.removeMany(keys.filter((key) => !DEVICE_KEY.test(key)));
};

/**
 * Everything this phone kept of the account that was signed in: meals waiting
 * to be sent and their photos, reminders, the widget, stored keys, and every
 * store. Whoever signs in next starts clean.
 */
export const clearLocalAccountData = async (): Promise<void> => {
  await bestEffort(clearQueue(asyncStorageQueue));
  await bestEffort(removePhotos());
  await removeCameraPhotos();
  await bestEffort(clearReminders());
  clearWidget();
  await bestEffort(clearAccountKeys());
  resetStores();
};

/** Meals logged offline that the server has not seen yet, which signing out would lose. */
export const unsentMeals = (): Promise<number> => pending(asyncStorageQueue);

/**
 * Signs this phone out. The account keeps everything; this phone keeps nothing
 * of it, so whoever signs in next starts clean. Meals already written to Health
 * stay there: they are the person's own, and signing out is not erasing.
 */
export const signOut = async (): Promise<void> => {
  await signOutOfServer();
  purchasesChangeHands();
  await forgetGoogleAccount();
  await clearLocalAccountData();
  router.replace("/welcome");
};

/**
 * Erases the account server side, then everything this phone kept. Throws a
 * ForgetError, and keeps everything, when the server could not be told: a
 * phone wiped while the account lives on would leave the data out of reach
 * of the person who asked for it gone.
 */
export const forgetEverything = async (): Promise<void> => {
  try {
    await apiFetch("/me", { method: "DELETE" });
  } catch (error) {
    throw new ForgetError(
      error instanceof Error && error.message === "network_error"
        ? "network"
        : "server"
    );
  }

  await forgetAllMealsInHealth();
  purchasesChangeHands();
  await forgetGoogleAccount();
  signedOutOnPurpose();
  await forgetSession();
  // Erasing everything includes what this phone downloaded for the account.
  await bestEffort(removeCatalog());
  await clearLocalAccountData();
  router.replace("/welcome");
};
