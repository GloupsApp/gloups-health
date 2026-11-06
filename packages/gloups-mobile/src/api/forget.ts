import { router } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiFetch } from './client';
import { forgetSession } from './session';
import { forgetAllMealsInHealth } from '@/health/sync';
import { clearWidget } from '@/lib/widget';
import { clearReminders } from '@/notify/reminders';
import { clear as clearQueue } from '@/queue/pending';
import { asyncStorageQueue, removePhotos } from '@/queue/store';
import { useAnalysisStore } from '@/store/analysis';
import { useBatchStore } from '@/store/batch';
import { useCoachStore } from '@/store/coach';
import { useDayStore } from '@/store/day';
import { useFavoritesStore } from '@/store/favorites';
import { useHabitsStore } from '@/store/habits';
import { useHistoryStore, useMealSearchStore } from '@/store/history';
import { useIdeasStore } from '@/store/ideas';
import { useMealStore } from '@/store/meal';
import { useMeStore } from '@/store/me';
import { usePlannedStore } from '@/store/planned';
import { useProductStore } from '@/store/product';
import { useProductSearchStore } from '@/store/productSearch';
import { useProgressStore } from '@/store/progress';
import { useScanSessionStore } from '@/store/scanSession';
import { useShoppingStore } from '@/store/shopping';
import { useWeekStore } from '@/store/week';

/** The erase never reached the server: nothing was deleted, here or there. */
export class ForgetError extends Error {
  constructor(readonly trouble: 'network' | 'server') {
    super(trouble === 'network' ? "Pas de réseau, rien n'a été effacé." : "Le serveur n'a pas répondu, rien n'a été effacé.");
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
  for (const store of STORES) store.setState(store.getInitialState() as never, true);
}

/**
 * Erases the account server side, then everything this phone kept. Throws a
 * ForgetError, and keeps everything, when the server could not be told: a
 * phone wiped while the account lives on would leave the data out of reach
 * of the person who asked for it gone.
 */
export async function forgetEverything(): Promise<void> {
  try {
    await apiFetch('/me', { method: 'DELETE' });
  } catch (error) {
    throw new ForgetError(error instanceof Error && error.message === 'network_error' ? 'network' : 'server');
  }

  await forgetAllMealsInHealth();
  await clearQueue(asyncStorageQueue).catch(() => undefined);
  await removePhotos().catch(() => undefined);
  await clearReminders().catch(() => undefined);
  clearWidget();
  await forgetSession();
  await AsyncStorage.clear();
  resetStores();
  router.replace('/welcome');
}
