import { tipAnswerSchema, safeParse, modelSchema } from '@gloups/contracts';
import { Array as Arr, Effect, Layer } from 'effect';
import { Agent } from '../../ai/agent';
import { Database } from '../../db/database';
import { Days } from '../../logging/application/days';
import { readAlternatives } from '../../logging/domain/meal';
import { Meals } from '../../logging/application/meals';
import { asUpstream } from '../../shared/domain/refusals';
import type { UserId } from '../../shared/domain/user-id';
import { TipJournal, TipUpstream, TipWriter, type TipBrief } from '../application/tip-ports';
import { GOAL_LABEL } from '../domain/coach';
import { buildTipsMessage, TIPS_SYSTEM_PROMPT } from './tips-prompt';

let cachedSchema: Record<string, unknown> | null = null;

function tipsJsonSchema(): Record<string, unknown> {
  if (cachedSchema === null) {
    cachedSchema = modelSchema(tipAnswerSchema);
  }
  return cachedSchema;
}

function upstream(cause: Error) {
  return TipUpstream.make({ cause: asUpstream(cause) });
}

export const tipJournalLayer = Layer.effect(
  TipJournal,
  Effect.gen(function* () {
    const days = yield* Days;
    const meals = yield* Meals;
    const db = yield* Database;

    const meal = (userId: UserId, mealId: string) =>
      Effect.all(
        [
          db.query.meal.findFirst({
            where: { id: mealId, userId },
            with: { items: { orderBy: { position: 'asc' } } },
          }),
          db.query.profile.findFirst({ where: { userId }, columns: { goal: true, timeZone: true } }),
        ],
        { concurrency: 'unbounded' },
      ).pipe(
        Effect.map(([row, profile]) =>
          row === undefined
            ? undefined
            : {
                ...row,
                items: Arr.map(row.items, (item) => ({
                  ...item,
                  alternatives: readAlternatives(item.alternatives),
                })),
                goal: profile?.goal,
                timeZone: profile?.timeZone,
              },
        ),
        Effect.orDie,
      );

    return TipJournal.of({
      meal,
      day: (userId, date, now) => days.getDay(userId, date, now),
      removeItem: (userId, mealId, itemId) =>
        meals.removeItem(userId, mealId, itemId, false).pipe(Effect.mapError(upstream)),
      resize: (userId, mealId, itemId, quantity) =>
        meals.resize(userId, mealId, itemId, quantity, undefined, false).pipe(Effect.mapError(upstream)),
      swapItem: (userId, mealId, itemId, name) =>
        meals.swapItem(userId, mealId, itemId, name, false).pipe(Effect.mapError(upstream)),
    });
  }),
);

export const tipWriterLayer = Layer.unwrap(
  Effect.gen(function* () {
    const agent = yield* Agent;
    const write = ({ userId, meal, lines, day, language }: TipBrief) =>
      agent
        .run<unknown>({
          system: TIPS_SYSTEM_PROMPT,
          effort: 'low',
          text: buildTipsMessage({
            goal: GOAL_LABEL[meal.goal ?? 'maintain'] ?? 'maintenir son poids',
            budgetKcal: day.budgetKcal,
            consumedKcal: day.consumedKcal,
            macros: [
              { label: 'protéines', ...day.protein },
              { label: 'glucides', ...day.carb },
              { label: 'lipides', ...day.fat },
            ],
            title: meal.title,
            totalKcal: meal.totalKcal,
            lines: Arr.map(lines, (line) => ({
              name: line.name,
              quantity: line.quantity,
              unit: line.unit,
              kcal: line.kcal,
              proteinG: line.proteinG,
              alternatives: line.alternatives,
            })),
          }),
          schema: tipsJsonSchema(),
          spend: { userId, purpose: 'tips' },
          language,
        })
        .pipe(
          Effect.map((answer) => {
            const parsed = safeParse(tipAnswerSchema, answer.parsed);
            return parsed.success ? parsed.data.tips : [];
          }),
          Effect.orDie,
        );

    return Layer.succeed(TipWriter, TipWriter.of({ write }));
  }),
);
