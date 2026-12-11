import { coachPlateSchema, leverSchema, type CoachPlate, safeParse, list } from '@gloups/contracts';
import { eq } from 'drizzle-orm';
import { Array as Arr, Effect, Layer, Schema } from 'effect';
import { Database } from '../../db/database';
import { requireRow } from '../../db/rows';
import * as tables from '../../db/schema';
import type { UserId } from '../../shared/domain/user-id';
import { CoachThreads, type CoachTurn } from '../application/coach-ports';
import type { CoachMeal } from '../domain/coach';

/** What the screen shows, newest last. Older turns stay in the table. */
const HISTORY_SHOWN = 50;

const mealsColumn = list(
  Schema.Struct({
    id: Schema.String,
    title: Schema.String,
    totalKcal: Schema.Finite,
    action: Schema.Literals(['logged', 'fixed', 'removed']),
  }),
);

function readPlate(column: unknown): CoachPlate | null {
  const parsed = safeParse(coachPlateSchema, column);
  return parsed.success ? parsed.data : null;
}

export function readMeals(column: unknown): CoachMeal[] {
  const parsed = safeParse(mealsColumn, column);
  return parsed.success ? parsed.data : [];
}

export const coachThreadsLayer = Layer.effect(
  CoachThreads,
  Effect.gen(function* () {
    const db = yield* Database;

    const clear = (userId: UserId) =>
      db
        .delete(tables.coachMessage)
        .where(eq(tables.coachMessage.userId, userId))
        .pipe(Effect.asVoid, Effect.orDie);

    const lever = (userId: UserId) =>
      db.query.coachLever
        .findFirst({
          where: { userId },
          orderBy: { weekOf: 'desc' },
          columns: { weekOf: true, title: true, kind: true, target: true },
        })
        .pipe(
          Effect.map((row) => {
            const parsed = safeParse(leverSchema, row);
            return parsed.success ? parsed.data : null;
          }),
          Effect.orDie,
        );

    const recent = (userId: UserId) =>
      db.query.coachMessage
        .findMany({
          where: { userId },
          orderBy: { createdAt: 'desc', sequence: 'desc' },
          limit: HISTORY_SHOWN,
          columns: { id: true, role: true, content: true, createdAt: true, meals: true, plate: true },
        })
        .pipe(
          Effect.map((rows) =>
            Arr.map(rows, (message) => ({
              id: message.id,
              role: message.role,
              content: message.content,
              createdAt: message.createdAt,
              meals: readMeals(message.meals),
              plate: readPlate(message.plate),
            })),
          ),
          Effect.orDie,
        );

    const stillLogged = (userId: UserId, mealIds: readonly string[]) =>
      db.query.meal.findMany({ where: { userId, id: { in: [...mealIds] } }, columns: { id: true } }).pipe(
        Effect.map((rows) => Arr.map(rows, ({ id }) => id)),
        Effect.orDie,
      );

    const answer = (userId: UserId, messageId: string) =>
      db.query.coachMessage
        .findFirst({
          where: { id: messageId, userId, role: 'assistant' },
          columns: { id: true, role: true, content: true, createdAt: true, meals: true, plate: true },
        })
        .pipe(
          Effect.map((message) =>
            message === undefined
              ? undefined
              : { ...message, meals: readMeals(message.meals), plate: readPlate(message.plate) },
          ),
          Effect.orDie,
        );

    const notePlate = (messageId: string, meals: CoachMeal[], plate: CoachPlate) =>
      db
        .update(tables.coachMessage)
        .set({ meals, plate })
        .where(eq(tables.coachMessage.id, messageId))
        .returning({ id: tables.coachMessage.id })
        .pipe(
          Effect.map(([saved]) => void requireRow(saved)),
          Effect.orDie,
        );

    const saveTurn = (userId: UserId, question: string, askedAt: Date, turn: CoachTurn) =>
      db
        .transaction((tx) =>
          Effect.gen(function* () {
            yield* tx
              .insert(tables.coachMessage)
              .values({ userId, role: 'user', content: question, createdAt: askedAt })
              .returning({ id: tables.coachMessage.id });
            const [saved] = yield* tx
              .insert(tables.coachMessage)
              .values({
                userId,
                role: 'assistant',
                content: turn.text,
                meals: turn.meals.length > 0 ? turn.meals : undefined,
                plate: turn.plate === null ? undefined : turn.plate,
              })
              .returning({ id: tables.coachMessage.id });
            return requireRow(saved).id;
          }),
        )
        .pipe(Effect.orDie);

    return CoachThreads.of({ clear, lever, recent, stillLogged, answer, notePlate, saveTurn });
  }),
);
