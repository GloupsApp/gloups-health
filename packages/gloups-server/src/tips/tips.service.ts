import { Effect } from 'effect';
import { BadRequestException, NotFoundException } from '../http/errors';
import { dayKey, tipAnswerSchema, type MealTip, type TipAction, type TipAnswer } from '@mioum/contracts';
import { z } from 'zod';
import type { Agent } from '../ai/agent.service';
import type { Days } from '../logging/application/days';
import { UserId } from '../shared/domain/user-id';
import { readAlternatives } from '../logging/infrastructure/meal-mapper';
import { MealsService } from '../meals/meals.service';
import type { Database } from '../db/database';
import { buildTipsMessage, TIPS_SYSTEM_PROMPT } from './tips.prompt';

/** Below both of these, a proposal moves nothing anyone would notice. */
const MIN_KCAL = 30;
const MIN_PROTEIN_G = 5;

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

interface Line {
  id: string;
  quantity: number;
  kcal: number;
  proteinG: number;
  alternatives: unknown;
}

export class TipsService {
  constructor(
    private readonly db: Database,
    private readonly agent: Agent,
    private readonly days: Days['Service'],
    private readonly meals: MealsService,
  ) {}

  /**
   * What could make a meal just logged lighter, when anything is worth saying.
   * The model picks the gesture and says it; the figures are the server's, by
   * the same arithmetic that applies it, so the tap does what the chip said.
   */
  suggest(userId: string, mealId: string, now?: Date) {
    return Effect.gen({ self: this }, function* () {
      now ??= new Date();
      const [meal, profile] = yield* Effect.all(
        [
          this.db.query.meal.findFirst({
            where: { id: mealId, userId },
            with: { items: { orderBy: { position: 'asc' } } },
          }),
          this.db.query.profile.findFirst({ where: { userId }, columns: { goal: true, timeZone: true } }),
        ],
        { concurrency: 'unbounded' },
      );
      if (!meal) return yield* Effect.fail(new NotFoundException('meal_not_found'));

      // Fat the estimate only assumed is still being asked about: trimming it
      // before the answer proposes to cut what may not be on the plate.
      const lines = meal.items.filter((item) => !item.hidden);
      if (meal.status !== 'ANALYZED' || lines.length === 0) return [];

      const day = yield* this.days.getDay(UserId.make(userId),
        dayKey(meal.eatenAt, profile?.timeZone ?? 'Europe/Paris'),
        now,
      );
      const answer = yield* this.agent.run<unknown>({
        system: TIPS_SYSTEM_PROMPT,
        effort: 'low',
        text: buildTipsMessage({
          goal: GOAL_LABEL[profile?.goal ?? 'MAINTAIN'] ?? 'maintenir son poids',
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
            alternatives: readAlternatives(line.alternatives),
          })),
        }),
        schema: tipsJsonSchema(),
        spend: { userId, purpose: 'tips' },
      });

      const parsed = tipAnswerSchema.safeParse(answer.parsed);
      if (!parsed.success) return [];

      const tips: MealTip[] = [];
      for (const tip of parsed.data.tips) {
        const line = lines[tip.line - 1];
        if (line === undefined || tips.some((kept) => kept.action.itemId === line.id)) continue;
        const after = afterTip(line, tip, meal.items.length);
        if (after === null) continue;

        const deltaKcal = after.kcal - line.kcal;
        const deltaProteinG = Math.round((after.proteinG - line.proteinG) * 10) / 10;
        if (Math.abs(deltaKcal) < MIN_KCAL && Math.abs(deltaProteinG) < MIN_PROTEIN_G) continue;

        tips.push({
          text: tip.text,
          action: {
            kind: tip.kind,
            itemId: line.id,
            ...(tip.kind === 'resize' ? { quantity: tip.quantity } : {}),
            ...(tip.kind === 'swap' ? { name: tip.name } : {}),
          },
          deltaKcal,
          deltaProteinG,
        });
      }
      return tips;
    });
  }

  /** A proposal taken is a choice, not a correction: the estimate learns nothing from it. */
  apply(userId: string, mealId: string, action: TipAction) {
    return Effect.suspend(() => {
      if (action.kind === 'remove') return this.meals.removeItem(userId, mealId, action.itemId, false);
      if (action.kind === 'resize' && action.quantity !== undefined) {
        return this.meals.resize(userId, mealId, action.itemId, action.quantity, undefined, false);
      }
      if (action.kind === 'swap' && action.name !== undefined) {
        return this.meals.swapItem(userId, mealId, action.itemId, action.name, false);
      }
      return Effect.fail(new BadRequestException('invalid_action'));
    });
  }
}

/** The line once the proposal is applied, or null when it cannot be. */
function afterTip(
  line: Line,
  tip: TipAnswer['tips'][number],
  lineCount: number,
): { kcal: number; proteinG: number } | null {
  if (tip.kind === 'resize') {
    if (line.quantity <= 0 || tip.quantity <= 0 || tip.quantity >= line.quantity) return null;
    const factor = tip.quantity / line.quantity;
    return { kcal: Math.round(line.kcal * factor), proteinG: line.proteinG * factor };
  }
  if (tip.kind === 'remove') return lineCount > 1 ? { kcal: 0, proteinG: 0 } : null;
  const chosen = readAlternatives(line.alternatives).find((other) => other.name === tip.name);
  return chosen === undefined ? null : { kcal: chosen.kcal, proteinG: chosen.proteinG };
}
