import type { DayState } from "@gloups/domain/Day/Day.state";
import type { ShoppingItem } from "@gloups/domain/Kitchen/ShoppingItem";
import type { Language } from "@gloups/domain/rules/language";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Semaphore from "effect/Semaphore";
import * as Str from "effect/String";

import { t } from "#i18n/index";
import type { Locales } from "#native/services/Locales";
import { Notifications, type Reminder } from "#native/services/Notifications";
import { spokenLanguage } from "#sync/language";

const SETTING_KEY = "gloups.reminders";

/** What the reminders are made of: today, as far as the phone knows. */
export interface Today {
  readonly date: string;
  readonly day: DayState;
  readonly shopping: readonly ShoppingItem[];
}

/** In the words of a sentence: "eggs, cream and flour". */
const missingLine = (
  names: Arr.NonEmptyReadonlyArray<string>,
  language: Language
): string => {
  const last = Arr.lastNonEmpty(names);

  return names.length === 1
    ? t(language, "planning.reminders.shopping.missingOne", { item: last })
    : t(language, "planning.reminders.shopping.missingMany", {
        items: Arr.join(Arr.initNonEmpty(names), ", "),
        last,
      });
};

/**
 * At 17:40, what tonight's dinner still needs: late enough to be home from
 * work, early enough to pass a shop.
 */
const shoppingReminder = (
  { date, day, shopping }: Today,
  language: Language
): Reminder | null => {
  const dinner = Arr.findFirst(
    day.plans,
    ({ doneMealId, mealType }) => mealType === "dinner" && doneMealId === null
  );
  const missing = Arr.flatMap(shopping, ({ checked, name, plannedFor }) =>
    !checked && plannedFor?.date === date ? [Str.toLowerCase(name)] : []
  );

  return Option.isSome(dinner) && Arr.isArrayNonEmpty(missing)
    ? {
        id: "gloups.reminder.shopping",
        title: t(language, "planning.reminders.shopping.title", {
          dish: dinner.value.title,
        }),
        body: missingLine(missing, language),
        href: "/courses",
        hour: 17,
        minute: 40,
      }
    : null;
};

/** At 20:30, once a day with nothing on it is worth a word. */
const journalReminder = (
  { day }: Today,
  language: Language
): Reminder | null =>
  Arr.isReadonlyArrayEmpty(day.meals) &&
  !Arr.some(day.reading, ({ failed }) => failed === null)
    ? {
        id: "gloups.reminder.journal",
        title: t(language, "planning.reminders.journal.title"),
        body: t(language, "planning.reminders.journal.body"),
        href: "/camera",
        hour: 20,
        minute: 30,
      }
    : null;

/**
 * Two reminders the phone keeps by itself. They only know what the app knew
 * when it was last open, so it writes them again each time the day changes.
 */
export class Reminders extends Context.Service<
  Reminders,
  {
    readonly isOn: Effect.Effect<boolean>;
    /** Whether the person ever turned them on or off. */
    readonly wasSet: Effect.Effect<boolean>;
    /** The phone no longer asks: only the system's settings can let them. */
    readonly isBlocked: Effect.Effect<boolean>;
    /** Asks the phone if it must. Answers whether they are on. */
    readonly turnOn: Effect.Effect<boolean>;
    readonly turnOff: Effect.Effect<void>;
    /** Writes them for this day, if they are on and something changed. */
    readonly sync: (today: Today) => Effect.Effect<void>;
    /** Writes them again in the language now chosen. */
    readonly speakAgain: Effect.Effect<void>;
    /** Drops them, and what the person chose of them: they sign out. */
    readonly clear: Effect.Effect<void>;
  }
>()("@gloups/mobile/reminders/Reminders") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const context = yield* Effect.context<
        KeyValueStore.KeyValueStore | Locales
      >();
      const notifications = yield* Notifications;
      const store = Context.get(context, KeyValueStore.KeyValueStore);

      const setting = Effect.orElseSucceed(
        store.get(SETTING_KEY),
        () => undefined
      );
      const isOn = Effect.map(setting, (said) => said === "on");

      let today: Today | null = null;
      /** What the phone holds. Null until this launch has written them once. */
      let scheduled: readonly Reminder[] | null = null;
      const cancelAll = Effect.suspend(() => {
        scheduled = null;

        return notifications.cancelAll;
      });

      const write = Effect.gen(function* () {
        if (today === null || !(yield* isOn)) {
          return;
        }

        const spoken = yield* Effect.provideContext(spokenLanguage, context);
        const wanted = Arr.filter(
          [shoppingReminder(today, spoken), journalReminder(today, spoken)],
          (reminder) => reminder !== null
        );

        if (Equal.equals(wanted, scheduled)) {
          return;
        }

        // All of them: an earlier version gave them names nobody knows.
        yield* cancelAll;
        yield* Effect.forEach(wanted, notifications.schedule, {
          concurrency: 1,
          discard: true,
        });
        scheduled = wanted;
        // The next change of the day tries again.
      }).pipe(Effect.ignore);

      // A launch tells of the day several times in a row.
      const turn = yield* Semaphore.make(1);
      const inTurn = <A>(work: Effect.Effect<A>) => turn.withPermit(work);

      return Reminders.of({
        isOn,
        wasSet: Effect.map(setting, (said) => said !== undefined),
        isBlocked: notifications.permission.pipe(
          Effect.map((permission) => permission === "blocked"),
          Effect.orElseSucceed(() => false)
        ),
        turnOn: Effect.gen(function* () {
          const isGranted = (yield* notifications.request) === "granted";
          yield* store.set(SETTING_KEY, isGranted ? "on" : "off");
          yield* write;

          return isGranted;
        }).pipe(
          Effect.orElseSucceed(() => false),
          inTurn
        ),
        turnOff: Effect.ignore(store.set(SETTING_KEY, "off")).pipe(
          Effect.andThen(Effect.ignore(cancelAll)),
          inTurn
        ),
        sync: (now) =>
          Effect.suspend(() => {
            today = now;

            return write;
          }).pipe(inTurn),
        speakAgain: inTurn(write),
        clear: Effect.suspend(() => {
          today = null;

          return Effect.ignore(store.remove(SETTING_KEY));
        }).pipe(Effect.andThen(Effect.ignore(cancelAll)), inTurn),
      });
    })
  );
}
