import { USUAL_WINDOW_DAYS, type MealType } from '@gloups/contracts';
import { and, eq } from 'drizzle-orm';
import { Array as Arr, Effect, Layer } from 'effect';
import { Database } from '../../db/database';
import { requireRow } from '../../db/rows';
import * as tables from '../../db/schema';
import { dateAt } from '../../shared/domain/wall-clock';
import type { UserId } from '../../shared/domain/user-id';
import { DayRecords, type HistoryOptions } from '../application/day-records';
import { toDomainMeal } from '../domain/meal';

const DAY_MS = 86_400_000;

export const dayRecordsLayer = Layer.effect(
  DayRecords,
  Effect.gen(function* () {
    const db = yield* Database;

    const profile = (userId: UserId) => db.query.profile.findFirst({ where: { userId } }).pipe(Effect.orDie);

    const currentAdjust = (userId: UserId) =>
      db.query.user.findFirst({ where: { id: userId }, columns: { budgetAdjustKcal: true } }).pipe(
        Effect.map((account) => requireRow(account).budgetAdjustKcal),
        Effect.orDie,
      );

    const adjustments = (userId: UserId) =>
      db.query.budgetAdjustment
        .findMany({ where: { userId }, columns: { createdAt: true, deltaKcal: true, undoneAt: true } })
        .pipe(Effect.orDie);

    const weightBefore = (userId: UserId, end: Date) =>
      db.query.weightEntry
        .findFirst({
          where: { userId, measuredAt: { lte: end } },
          orderBy: { measuredAt: 'desc' },
          columns: { kg: true },
        })
        .pipe(
          Effect.map((reading) => reading?.kg),
          Effect.orDie,
        );

    const day = (userId: UserId, date: string, start: Date, end: Date) => {
      const midnight = dateAt(`${date}T00:00:00.000Z`);
      return Effect.all(
        [
          // Activity days are keyed by the calendar date the phone read them under;
          // the fortnight before is the usual day the objective starts from.
          db.query.activityDay.findMany({
            where: {
              userId,
              date: { gte: dateAt(midnight.getTime() - USUAL_WINDOW_DAYS * DAY_MS), lte: midnight },
            },
            columns: { date: true, activeKcal: true, steps: true },
          }),
          db.query.meal.findMany({
            where: { userId, eatenAt: { gte: start, lte: end } },
            orderBy: { eatenAt: 'asc' },
            with: { items: true, photos: true },
          }),
          db.query.hungerDay.findFirst({
            where: { userId: { eq: userId }, date: { eq: midnight } },
            columns: { level: true },
          }),
          db.query.fastedMoment.findMany({
            where: { userId, date: { eq: midnight } },
            columns: { mealType: true },
          }),
        ],
        { concurrency: 'unbounded' },
      ).pipe(
        Effect.map(([readings, meals, hunger, fasted]) => ({
          readings,
          meals: Arr.map(meals, toDomainMeal),
          hunger: hunger?.level,
          fasted: Arr.map(fasted, ({ mealType }) => mealType),
        })),
        Effect.orDie,
      );
    };

    const page = (userId: UserId, options: HistoryOptions) =>
      db.query.meal
        .findMany({
          where: {
            userId,
            status: 'analyzed',
            ...(options.before === undefined ? {} : { eatenAt: { lt: options.before } }),
            ...(options.query === undefined
              ? {}
              : {
                  OR: [
                    { title: { ilike: `%${options.query}%` } },
                    { items: { name: { ilike: `%${options.query}%` } } },
                  ],
                }),
          },
          orderBy: { eatenAt: 'desc' },
          limit: options.limit + 1,
          with: { items: true, photos: true },
        })
        .pipe(
          Effect.map((rows) => {
            const kept = rows.slice(0, options.limit);
            return {
              meals: Arr.map(kept, toDomainMeal),
              nextBefore: rows.length > options.limit ? (kept.at(-1)?.eatenAt.toISOString() ?? null) : null,
            };
          }),
          Effect.orDie,
        );

    const historyProfile = (userId: UserId) =>
      db.query.profile
        .findFirst({ where: { userId }, with: { user: { columns: { budgetAdjustKcal: true } } } })
        .pipe(
          Effect.map((row) =>
            row === undefined ? undefined : { ...row, budgetAdjustKcal: row.user.budgetAdjustKcal },
          ),
          Effect.orDie,
        );

    const historyRecord = (userId: UserId, dates: readonly string[]) => {
      const span = [...dates].sort();
      return Effect.all(
        [
          // Each day also reads the fortnight before it, for its usual day.
          db.query.activityDay.findMany({
            where: {
              userId,
              date: {
                gte: dateAt(Date.parse(`${span[0]}T00:00:00.000Z`) - USUAL_WINDOW_DAYS * DAY_MS),
                lte: dateAt(`${span[span.length - 1]}T00:00:00.000Z`),
              },
            },
            columns: { date: true, activeKcal: true },
          }),
          db.query.weightEntry.findMany({
            where: { userId },
            orderBy: { measuredAt: 'asc' },
            columns: { measuredAt: true, kg: true },
          }),
          adjustments(userId),
        ],
        { concurrency: 'unbounded' },
      ).pipe(
        Effect.map(([activity, weights, corrections]) => ({
          activity,
          weights,
          adjustments: corrections,
        })),
        Effect.orDie,
      );
    };

    const saveHunger = (userId: UserId, date: Date, level: number) =>
      db
        .insert(tables.hungerDay)
        .values({ userId, date, level })
        .onConflictDoUpdate({
          target: [tables.hungerDay.userId, tables.hungerDay.date],
          set: { level },
        })
        .pipe(Effect.asVoid, Effect.orDie);

    const setFasted = (userId: UserId, date: Date, mealType: MealType, fasted: boolean) => {
      const moment = mealType as 'breakfast' | 'lunch' | 'dinner';
      return fasted
        ? db
            .insert(tables.fastedMoment)
            .values({ userId, date, mealType: moment })
            .onConflictDoNothing()
            .pipe(Effect.asVoid, Effect.orDie)
        : db
            .delete(tables.fastedMoment)
            .where(
              and(
                eq(tables.fastedMoment.userId, userId),
                eq(tables.fastedMoment.date, date),
                eq(tables.fastedMoment.mealType, moment),
              ),
            )
            .pipe(Effect.asVoid, Effect.orDie);
    };

    return DayRecords.of({
      profile,
      currentAdjust,
      adjustments,
      weightBefore,
      day,
      page,
      historyProfile,
      historyRecord,
      saveHunger,
      setFasted,
    });
  }),
);
