import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { DaySummary, ShoppingItem } from '@gloups/contracts';

const SETTING_KEY = 'gloups.reminders';

/**
 * Late enough to be home from work, early enough to still pass a shop. A
 * reminder about missing ingredients at nine in the evening is a reproach,
 * not a help.
 */
const SHOPPING_HOUR = 17;
const SHOPPING_MINUTE = 40;
/** Once the evening is over and a day with nothing on it is worth a word. */
const JOURNAL_HOUR = 20;
const JOURNAL_MINUTE = 30;

/** Fixed names: scheduling under one replaces what it held, so nothing doubles. */
const SHOPPING_ID = 'gloups.reminder.shopping';
const JOURNAL_ID = 'gloups.reminder.journal';

/** Every scheduling runs after the one before: launch reads the day several times at once. */
let chain: Promise<unknown> = Promise.resolve();
/** What is scheduled now, so an unchanged day schedules nothing. */
let scheduled: string | null = null;

export async function remindersOn(): Promise<boolean> {
  return (await AsyncStorage.getItem(SETTING_KEY)) === 'on';
}

/** Turning them on is also when the phone gets asked; a refusal turns them off. */
export async function setReminders(on: boolean): Promise<boolean> {
  if (!on) {
    await AsyncStorage.setItem(SETTING_KEY, 'off');
    scheduled = null;
    await Notifications.cancelAllScheduledNotificationsAsync();
    return false;
  }

  const asked = await Notifications.requestPermissionsAsync();
  const granted = asked.status === 'granted';
  await AsyncStorage.setItem(SETTING_KEY, granted ? 'on' : 'off');
  return granted;
}

/**
 * True once the phone stopped asking: the switch can then only send the
 * person to the system settings, with Linking.openSettings.
 */
export async function remindersBlocked(): Promise<boolean> {
  const permission = await Notifications.getPermissionsAsync();
  return permission.status === 'denied' && !permission.canAskAgain;
}

/** Drops every reminder and what was remembered of them, for an account being erased. */
export async function clearReminders(): Promise<void> {
  scheduled = null;
  await AsyncStorage.removeItem(SETTING_KEY);
  await Notifications.cancelAllScheduledNotificationsAsync();
}

function ingredientsLine(items: ShoppingItem[], date: string): string | null {
  const missing = items
    .filter((item) => !item.checked && item.plannedDate === date)
    .map((item) => item.name.toLowerCase());
  if (missing.length === 0) return null;
  if (missing.length === 1) return `Il te manque ${missing[0]}, si tu passes quelque part.`;
  return `Il te manque ${missing.slice(0, -1).join(', ')} et ${missing[missing.length - 1]}, si tu passes quelque part.`;
}

/**
 * Both reminders are rewritten from what the day currently holds, every time
 * the day is read. They are local, so they can only know what the app knew
 * when it was last opened: rescheduling on every read is what keeps them true.
 */
export function syncReminders(summary: DaySummary, shopping: ShoppingItem[], date: string): Promise<void> {
  const run = chain.then(() => schedule(summary, shopping, date));
  chain = run.catch(() => undefined);
  return run;
}

async function schedule(summary: DaySummary, shopping: ShoppingItem[], date: string): Promise<void> {
  if (!(await remindersOn())) return;

  const dinner = summary.planned.find((meal) => meal.mealType === 'dinner') ?? null;
  const missing = dinner === null ? null : ingredientsLine(shopping, date);
  const plan = {
    shopping:
      dinner !== null && missing !== null ? { title: `${dinner.title} ce soir`, body: missing, data: { href: '/courses' } } : null,
    journal: summary.meals.length === 0,
  };
  const key = JSON.stringify(plan);
  if (key === scheduled) return;
  // A launch starts clean once: earlier versions scheduled under random names.
  if (scheduled === null) await Notifications.cancelAllScheduledNotificationsAsync();

  if (plan.shopping !== null) {
    await Notifications.scheduleNotificationAsync({
      identifier: SHOPPING_ID,
      content: plan.shopping,
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: SHOPPING_HOUR,
        minute: SHOPPING_MINUTE,
      },
    });
  } else {
    await Notifications.cancelScheduledNotificationAsync(SHOPPING_ID);
  }

  if (plan.journal) {
    await Notifications.scheduleNotificationAsync({
      identifier: JOURNAL_ID,
      content: {
        title: 'Ta journée est vide',
        body: 'Une photo suffit, même tard\u00a0: Gloups compte pour toi.',
        data: { href: '/camera' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: JOURNAL_HOUR,
        minute: JOURNAL_MINUTE,
      },
    });
  } else {
    await Notifications.cancelScheduledNotificationAsync(JOURNAL_ID);
  }

  scheduled = key;
}
