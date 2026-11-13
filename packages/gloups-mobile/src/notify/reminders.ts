import type { DaySummary, ShoppingItem } from "@gloups/contracts";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";

import { t } from "@/i18n";

const SETTING_KEY = "gloups.reminders";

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
const SHOPPING_ID = "gloups.reminder.shopping";
const JOURNAL_ID = "gloups.reminder.journal";

/** Every scheduling runs after the one before: launch reads the day several times at once. */
let chain: Promise<unknown> = Promise.resolve();

/** What is scheduled now, words included, so an unchanged day schedules nothing and a new language reschedules. */
let scheduled: string | null = null;

/*
 * Screens call these without a catch. Storage and the notification module can
 * reject from native code with no stack, so each answers "off" instead.
 */

export async function remindersOn(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(SETTING_KEY)) === "on";
  } catch {
    return false;
  }
}

/** Turning them on is also when the phone gets asked; a refusal turns them off. */
export async function setReminders(on: boolean): Promise<boolean> {
  try {
    if (!on) {
      await AsyncStorage.setItem(SETTING_KEY, "off");
      scheduled = null;
      await Notifications.cancelAllScheduledNotificationsAsync();

      return false;
    }

    const asked = await Notifications.requestPermissionsAsync();
    const granted = asked.status === "granted";
    await AsyncStorage.setItem(SETTING_KEY, granted ? "on" : "off");

    return granted;
  } catch {
    return false;
  }
}

/**
 * True once the phone stopped asking: the switch can then only send the
 * person to the system settings, with Linking.openSettings.
 */
export async function remindersBlocked(): Promise<boolean> {
  try {
    const permission = await Notifications.getPermissionsAsync();

    return permission.status === "denied" && !permission.canAskAgain;
  } catch {
    return false;
  }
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

  if (missing.length === 0) {
    return null;
  }
  if (missing.length === 1) {
    return t("planning.reminders.shopping.missingOne", { item: missing[0] });
  }
  return t("planning.reminders.shopping.missingMany", {
    items: missing.slice(0, -1).join(", "),
    last: missing.at(-1),
  });
}

/**
 * Both reminders are rewritten from what the day currently holds, every time
 * the day is read. They are local, so they can only know what the app knew
 * when it was last opened: rescheduling on every read is what keeps them true.
 */
export function syncReminders(
  summary: DaySummary,
  shopping: ShoppingItem[],
  date: string
): Promise<void> {
  // Callers fire and forget, and the next read reschedules from scratch, so a
  // native scheduling failure must not surface as an unhandled rejection.
  const run = chain
    .then(() => schedule(summary, shopping, date))
    .catch(() => {});

  chain = run;

  return run;
}

async function schedule(
  summary: DaySummary,
  shopping: ShoppingItem[],
  date: string
): Promise<void> {
  if (!(await remindersOn())) {
    return;
  }

  const dinner =
    summary.planned.find((meal) => meal.mealType === "dinner") ?? null;

  const missing = dinner === null ? null : ingredientsLine(shopping, date);

  const plan = {
    shopping:
      dinner !== null && missing !== null
        ? {
            body: missing,
            data: { href: "/courses" },
            title: t("planning.reminders.shopping.title", {
              dish: dinner.title,
            }),
          }
        : null,
    // The words are in the plan, so a language change makes it differ and reschedules.
    journal:
      summary.meals.length === 0
        ? {
            body: t("planning.reminders.journal.body"),
            data: { href: "/camera" },
            title: t("planning.reminders.journal.title"),
          }
        : null,
  };

  const key = JSON.stringify(plan);

  if (key === scheduled) {
    return;
  }
  // A launch starts clean once: earlier versions scheduled under random names.
  if (scheduled === null) {
    await Notifications.cancelAllScheduledNotificationsAsync();
  }

  if (plan.shopping === null) {
    await Notifications.cancelScheduledNotificationAsync(SHOPPING_ID);
  } else {
    await Notifications.scheduleNotificationAsync({
      identifier: SHOPPING_ID,
      content: plan.shopping,
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: SHOPPING_HOUR,
        minute: SHOPPING_MINUTE,
      },
    });
  }

  if (plan.journal === null) {
    await Notifications.cancelScheduledNotificationAsync(JOURNAL_ID);
  } else {
    await Notifications.scheduleNotificationAsync({
      identifier: JOURNAL_ID,
      content: plan.journal,
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: JOURNAL_HOUR,
        minute: JOURNAL_MINUTE,
      },
    });
  }

  scheduled = key;
}
