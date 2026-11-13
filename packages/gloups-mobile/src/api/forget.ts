import AsyncStorage from "@react-native-async-storage/async-storage";
import { router } from "expo-router";

import { purchasesChangeHands } from "@/billing/purchases";
import { forgetAllMealsInHealth } from "@/health/sync";
import { t } from "@/i18n";
import { clearWidget } from "@/lib/widget";
import { clearReminders } from "@/notify/reminders";
import { clear as clearQueue, pending } from "@/queue/pending";
import { asyncStorageQueue, removePhotos } from "@/queue/store";
import { useAnalysisStore } from "@/store/analysis";
import { useBatchStore } from "@/store/batch";
import { useCoachStore } from "@/store/coach";
import { useDayStore } from "@/store/day";
import { useFavoritesStore } from "@/store/favorites";
import { useHabitsStore } from "@/store/habits";
import { useHistoryStore, useMealSearchStore } from "@/store/history";
import { useIdeasStore } from "@/store/ideas";
import { useMeStore } from "@/store/me";
import { useMealStore } from "@/store/meal";
import { usePlannedStore } from "@/store/planned";
import { useProductStore } from "@/store/product";
import { useProductSearchStore } from "@/store/productSearch";
import { useProgressStore } from "@/store/progress";
import { useScanSessionStore } from "@/store/scanSession";
import { useShoppingStore } from "@/store/shopping";
import { useWeekStore } from "@/store/week";

import { signOutOfServer } from "./auth";
import { apiFetch, signedOutOnPurpose } from "./client";
import { forgetGoogleAccount } from "./native-sign-in";
import { forgetSession } from "./session";

/** The erase never reached the server: nothing was deleted, here or there. */
export class ForgetError extends Error {
  constructor(readonly trouble: "network" | "server") {
    super(
      t(
        trouble === "network"
          ? "account.forget.network"
          : "account.forget.server"
      )
    );
  }
}

interface Resettable {
  getInitialState: () => unknown;
  setState: (state: never, replace: true) => void;
}

/** Every store back to the state it had at launch, so no screen shows the old account. */
const STORES: Resettable[] = [
  useAnalysisStore,
  useBatchStore,
  useCoachStore,
  useDayStore,
  useFavoritesStore,
  useHabitsStore,
  useHistoryStore,
  useMealSearchStore,
  useIdeasStore,
  useMealStore,
  useMeStore,
  usePlannedStore,
  useProductStore,
  useProductSearchStore,
  useProgressStore,
  useScanSessionStore,
  useShoppingStore,
  useWeekStore,
];

/** Another account takes over this phone: nothing of the previous one may show. */
export function resetStores(): void {
  for (const store of STORES)
    store.setState(store.getInitialState() as never, true);
}

/** Meals logged offline that the server has not seen yet, which signing out would lose. */
export function unsentMeals(): Promise<number> {
  return pending(asyncStorageQueue);
}

/**
 * Signs this phone out. The account keeps everything; this phone keeps nothing
 * of it, so whoever signs in next starts clean. Meals already written to Health
 * stay there: they are the person's own, and signing out is not erasing.
 */
export async function signOut(): Promise<void> {
  await signOutOfServer();
  purchasesChangeHands();
  await forgetGoogleAccount();
  await clearQueue(asyncStorageQueue).catch(() => undefined);
  await removePhotos().catch(() => undefined);
  await clearReminders().catch(() => undefined);
  clearWidget();
  await AsyncStorage.clear();
  resetStores();
  router.replace("/welcome");
}

/**
 * Erases the account server side, then everything this phone kept. Throws a
 * ForgetError, and keeps everything, when the server could not be told: a
 * phone wiped while the account lives on would leave the data out of reach
 * of the person who asked for it gone.
 */
export async function forgetEverything(): Promise<void> {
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
  await clearQueue(asyncStorageQueue).catch(() => undefined);
  await removePhotos().catch(() => undefined);
  await clearReminders().catch(() => undefined);
  clearWidget();
  purchasesChangeHands();
  await forgetGoogleAccount();
  signedOutOnPurpose();
  await forgetSession();
  await AsyncStorage.clear();
  resetStores();
  router.replace("/welcome");
}
