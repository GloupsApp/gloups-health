import {
  dayKey,
  dayWindow,
  type DaySummary,
  type HungerLevel,
  type Meal,
  type MealType,
} from '@gloups/contracts';
import { Context, DateTime, Effect, Layer } from 'effect';
import { adjustAt } from '../../shared/domain/body-history';
import type { UserId } from '../../shared/domain/user-id';
import { dayObjectives, daySummary, hungerValue, mealDates } from '../domain/day';
import { DayNeighbours } from './day-neighbours';
import { DayRecords, type HistoryOptions } from './day-records';
import { dateAt } from '../../shared/domain/wall-clock';

export class Days extends Context.Service<
  Days,
  {
    /** The journal beyond today. A day's total means nothing without the day's objective beside it. */
    history(
      userId: UserId,
      options: HistoryOptions,
    ): Effect.Effect<{ meals: Meal[]; nextBefore: string | null; objectives: Record<string, number> }>;
    /** Tonight's answer, which the fortnight review reads back later. */
    setHunger(userId: UserId, level: HungerLevel): Effect.Effect<void>;
    /**
     * A meal said to have been skipped that day, or taken back. A fast is a meal
     * not eaten, not one left unwritten, and the day reads as whole with it.
     */
    setFasted(userId: UserId, date: string, mealType: MealType, fasted: boolean): Effect.Effect<void>;
    getDay(userId: UserId, date: string, now?: Date): Effect.Effect<DaySummary>;
  }
>()('@gloups/server/logging/application/days') {
  static readonly layer = Layer.effect(
    Days,
    Effect.gen(function* () {
      const records = yield* DayRecords;
      const neighbours = yield* DayNeighbours;

      const history = Effect.fn('Days.history')(function* (userId: UserId, options: HistoryOptions) {
        const { meals, nextBefore } = yield* records.page(userId, options);
        const profile = yield* records.historyProfile(userId);
        if (profile === undefined) return { meals, nextBefore, objectives: {} };

        const dates = mealDates(meals, profile.timeZone);
        if (dates.length === 0) return { meals, nextBefore, objectives: {} };

        const record = yield* records.historyRecord(userId, dates);
        const now = yield* DateTime.nowAsDate;
        return { meals, nextBefore, objectives: dayObjectives(profile, record, dates, now) };
      });

      const setHunger = Effect.fn('Days.setHunger')(function* (userId: UserId, level: HungerLevel) {
        const now = yield* DateTime.nowAsDate;
        const profile = yield* records.profile(userId);
        const date = dateAt(`${dayKey(now, profile?.timeZone ?? 'Europe/Paris')}T00:00:00.000Z`);
        yield* records.saveHunger(userId, date, hungerValue(level));
      });

      const setFasted = Effect.fn('Days.setFasted')(function* (
        userId: UserId,
        date: string,
        mealType: MealType,
        fasted: boolean,
      ) {
        yield* records.setFasted(userId, dateAt(`${date}T00:00:00.000Z`), mealType, fasted);
      });

      const getDay = Effect.fn('Days.getDay')(function* (userId: UserId, date: string, at?: Date) {
        const now = at ?? (yield* DateTime.nowAsDate);
        const profile = yield* records.profile(userId);
        const timeZone = profile?.timeZone ?? 'Europe/Paris';

        // The fortnight review lives here: it costs one query on every other day,
        // and no screen has to remember to ask for it. Today only: reading back
        // through the journal must not move anything.
        const today = date === dayKey(now, timeZone);
        if (today) yield* neighbours.review(userId, now);

        const current = yield* records.currentAdjust(userId);
        const { start, end } = dayWindow(date, timeZone);

        // A past day keeps the body and the corrections it had; today, the
        // profile already holds the latest weighing.
        let adjust = current;
        let weightKg = profile?.weightKg ?? 0;
        if (!today && profile !== undefined && end < now) {
          const [adjustments, reading] = yield* Effect.all(
            [records.adjustments(userId), records.weightBefore(userId, end)],
            { concurrency: 'unbounded' },
          );
          adjust = adjustAt(adjustments, end, current);
          weightKg = reading ?? weightKg;
        }

        const [day, planned] = yield* Effect.all(
          [records.day(userId, date, start, end), neighbours.planned(userId, date)],
          { concurrency: 'unbounded' },
        );

        return daySummary({
          date,
          today,
          profile,
          timeZone,
          weightKg,
          adjust,
          record: { ...day, planned },
          adjustment: today ? yield* neighbours.pendingAdjustment(userId) : null,
          now,
        });
      });

      return Days.of({ history, setHunger, setFasted, getDay });
    }),
  );
}
