import { USUAL_WINDOW_DAYS } from '@gloups/contracts';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { Effect, Layer, Number as Num } from 'effect';
import { Database } from '../../db/database';
import { requireRow } from '../../db/rows';
import * as tables from '../../db/schema';
import type { UserId } from '../../shared/domain/user-id';
import { BudgetReviews } from '../application/budget-reviews';
import { dateAt } from '../../shared/domain/wall-clock';
import type { Adjustment, ReviewAccount, ReviewOutcome } from '../domain/budget-review';

const DAY_MS = 24 * 60 * 60 * 1000;

export const budgetReviewsLayer = Layer.effect(
  BudgetReviews,
  Effect.gen(function* () {
    const db = yield* Database;

    const pending = (userId: UserId) =>
      db.query.budgetAdjustment
        .findFirst({
          where: { userId, acknowledgedAt: { isNull: true }, undoneAt: { isNull: true } },
          orderBy: { createdAt: 'desc' },
        })
        .pipe(
          Effect.map((row) =>
            row === undefined
              ? null
              : {
                  id: row.id,
                  deltaKcal: row.deltaKcal,
                  budgetKcal: row.budgetKcal,
                  observedKgPerWeek: row.observedKgPerWeek,
                  askedKgPerWeek: row.askedKgPerWeek,
                  daysLogged: row.daysLogged,
                  weighIns: row.weighIns,
                  hungryDays: row.hungryDays,
                  verdict: row.verdict as Adjustment['verdict'],
                },
          ),
          Effect.orDie,
        );

    const acknowledge = (userId: UserId, now: Date) =>
      db
        .update(tables.budgetAdjustment)
        .set({ acknowledgedAt: now })
        .where(
          and(
            eq(tables.budgetAdjustment.userId, userId),
            isNull(tables.budgetAdjustment.acknowledgedAt),
            isNull(tables.budgetAdjustment.undoneAt),
          ),
        )
        .pipe(Effect.asVoid, Effect.orDie);

    const latestMove = (userId: UserId) =>
      db.query.budgetAdjustment
        .findFirst({
          where: { userId, undoneAt: { isNull: true }, deltaKcal: { ne: 0 } },
          orderBy: { createdAt: 'desc' },
        })
        .pipe(Effect.orDie);

    const undo = (userId: UserId, move: { readonly id: string; readonly deltaKcal: number }, now: Date) =>
      db
        .transaction((tx) =>
          Effect.gen(function* () {
            const [undone] = yield* tx
              .update(tables.budgetAdjustment)
              .set({
                undoneAt: now,
                acknowledgedAt: sql`coalesce(${tables.budgetAdjustment.acknowledgedAt}, ${now})`,
              })
              .where(and(eq(tables.budgetAdjustment.id, move.id), isNull(tables.budgetAdjustment.undoneAt)))
              .returning({ id: tables.budgetAdjustment.id });
            if (undone === undefined) return false;

            yield* tx
              .update(tables.user)
              .set({ budgetAdjustKcal: sql`${tables.user.budgetAdjustKcal} - ${move.deltaKcal}` })
              .where(eq(tables.user.id, userId));
            return true;
          }),
        )
        .pipe(Effect.orDie);

    const account = (userId: UserId) =>
      db.query.user
        .findFirst({
          where: { id: userId },
          columns: { createdAt: true, reviewAfter: true, budgetAdjustKcal: true },
        })
        .pipe(Effect.map(requireRow), Effect.orDie);

    const profile = (userId: UserId) => db.query.profile.findFirst({ where: { userId } }).pipe(Effect.orDie);

    const window = (userId: UserId, since: Date, now: Date) =>
      Effect.all(
        [
          db.query.weightEntry.findMany({
            where: { userId, measuredAt: { gte: since } },
            orderBy: { measuredAt: 'asc' },
            columns: { measuredAt: true, kg: true },
          }),
          db.query.meal.findMany({
            where: { userId, status: 'analyzed', eatenAt: { gte: since } },
            columns: { eatenAt: true, mealType: true, totalKcal: true },
          }),
          db.query.hungerDay.findMany({
            where: { userId, date: { gte: since } },
            columns: { level: true },
          }),
          db.query.fastedMoment.findMany({
            where: { userId, date: { gte: since } },
            columns: { date: true, mealType: true },
          }),
          db.query.activityDay.findMany({
            where: { userId, date: { gte: dateAt(now.getTime() - (USUAL_WINDOW_DAYS + 1) * DAY_MS) } },
            columns: { date: true, activeKcal: true },
          }),
        ],
        { concurrency: 'unbounded' },
      ).pipe(
        Effect.map(([weights, meals, evenings, fasts, activity]) => ({
          weights,
          meals,
          evenings,
          fasts,
          activity,
        })),
        Effect.orDie,
      );

    const finish = (userId: UserId, previous: ReviewAccount, outcome: ReviewOutcome) =>
      db
        .transaction((tx) =>
          Effect.gen(function* () {
            const { reviewAfter, budgetAdjustKcal, verdict } = outcome;
            const [updated] = yield* tx
              .update(tables.user)
              .set({ reviewAfter, budgetAdjustKcal })
              .where(
                and(
                  eq(tables.user.id, userId),
                  eq(tables.user.budgetAdjustKcal, previous.budgetAdjustKcal),
                  previous.reviewAfter === null
                    ? isNull(tables.user.reviewAfter)
                    : eq(tables.user.reviewAfter, previous.reviewAfter),
                ),
              )
              .returning({ id: tables.user.id });
            if (updated === undefined || verdict === undefined) return false;

            yield* tx.insert(tables.budgetAdjustment).values({
              userId,
              deltaKcal: verdict.deltaKcal,
              budgetKcal: verdict.budgetKcal,
              observedKgPerWeek: Num.round(verdict.observed, 2),
              askedKgPerWeek: verdict.asked,
              daysLogged: verdict.daysLogged,
              weighIns: verdict.weighIns,
              hungryDays: verdict.hungryDays,
              verdict: verdict.verdict,
            });
            return true;
          }),
        )
        .pipe(Effect.orDie);

    return BudgetReviews.of({ pending, acknowledge, latestMove, undo, account, profile, window, finish });
  }),
);
