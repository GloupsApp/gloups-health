import { tipAnswerSchema } from '@gloups/contracts';
import { Effect, Layer } from 'effect';
import { z } from 'zod';
import type { Agent } from '../../ai/agent.service';
import { Database } from '../../db/database';
import type { Days } from '../../logging/application/days';
import { readAlternatives } from '../../logging/domain/meal';
import type { MealsService } from '../../logging/http/meals';
import type { UserId } from '../../shared/domain/user-id';
import { TipJournal, TipUpstream, TipWriter, type TipBrief } from '../application/tip-ports';
import { buildTipsMessage, TIPS_SYSTEM_PROMPT } from './tips-prompt';

const GOAL_LABEL: Record<string, string> = {
  LOSE: 'perdre du poids',
  MAINTAIN: 'maintenir son poids',
  GAIN: 'prendre du muscle',
};

let cachedSchema: Record<string, unknown> | null = null;

function tipsJsonSchema(): Record<string, unknown> {
  if (cachedSchema === null) {
    const { $schema, ...rest } = z.toJSONSchema(tipAnswerSchema, { io: 'input' }) as Record<string, unknown>;
    void $schema;
    cachedSchema = rest;
  }
  return cachedSchema;
}

function upstream(cause: Error) {
  return new TipUpstream({ cause });
}

export function tipJournalLayer(days: Days['Service'], meals: MealsService) {
  return Layer.effect(
    TipJournal,
    Effect.gen(function* () {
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
                  items: row.items.map((item) => ({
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
}

export function tipWriterLayer(agent: Agent) {
  const write = ({ userId, meal, lines, day }: TipBrief) =>
    agent
      .run<unknown>({
        system: TIPS_SYSTEM_PROMPT,
        effort: 'low',
        text: buildTipsMessage({
          goal: GOAL_LABEL[meal.goal ?? 'MAINTAIN'] ?? 'maintenir son poids',
          budgetKcal: day.budgetKcal,
          consumedKcal: day.consumedKcal,
          macros: [
            { label: 'protéines', ...day.protein },
            { label: 'glucides', ...day.carb },
            { label: 'lipides', ...day.fat },
          ],
          title: meal.title,
          totalKcal: meal.totalKcal,
          lines: lines.map((line) => ({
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
      })
      .pipe(
        Effect.map((answer) => {
          const parsed = tipAnswerSchema.safeParse(answer.parsed);
          return parsed.success ? parsed.data.tips : [];
        }),
        Effect.orDie,
      );

  return Layer.succeed(TipWriter, TipWriter.of({ write }));
}
