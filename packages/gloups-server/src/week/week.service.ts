import { Effect } from 'effect';
import * as tables from '../db/schema';
import { UnprocessableEntityException } from '../http/errors';
import { Logger } from '../logger';
import {
  inPantry,
  weekAnswerSchema,
  type MealType,
  type PlannedMeal,
  type WeekMeal,
  type WeekRequest,
} from '@mioum/contracts';
import { z } from 'zod';
import type { Agent } from '../ai/agent.service';
import { IncrementalItemParser } from '../analysis/item-stream';
import { DaysService } from '../days/days.service';
import { PlannedService } from '../planned/planned.service';
import type { Database } from '../db/database';
import { QuotaService, type QuotaState } from '../quota/quota.service';
import { readKitchen } from '../profile/kitchen';
import { slotTarget } from '../ideas/slot-target';
import { inspiration, recentTitles } from '../ai/variety';
import { buildWeekMessage, WEEK_SYSTEM_PROMPT } from './week.prompt';

/** Below this, a slot is not worth a meal: its day is already full. */
const MIN_KCAL = 150;
/** How far past its part a meal may go before it eats into the dessert. */
const OVERSHOOT = 1.1;
const itemSchema = weekAnswerSchema.shape.meals.element;

let cachedSchema: Record<string, unknown> | null = null;

function answerJsonSchema(): Record<string, unknown> {
  if (cachedSchema === null) {
    const { $schema, ...rest } = z.toJSONSchema(weekAnswerSchema, { io: 'input' }) as Record<string, unknown>;
    void $schema;
    cachedSchema = rest;
  }
  return cachedSchema;
}

export class WeekService {
  private readonly logger = new Logger(WeekService.name);

  constructor(
    private readonly agent: Agent,
    private readonly days: DaysService,
    private readonly planned: PlannedService,
    private readonly db: Database,
    private readonly quota: QuotaService,
  ) {}

  /**
   * Every slot asked for gets a meal sized for its part of its day, in one
   * question. Each meal is planned as soon as it is written, its ingredients
   * go on the list, and it is yielded: a stream cut halfway keeps what came.
   */
  async *plan(
    userId: string,
    request: WeekRequest,
    now = new Date(),
  ): AsyncGenerator<
    { type: 'started' } | { type: 'meal'; meal: PlannedMeal } | { type: 'done'; quota: QuotaState }
  > {
    const unique = [
      ...new Map(request.slots.map((slot) => [`${slot.date}:${slot.mealType}`, slot])).values(),
    ];
    const dates = [...new Set(unique.map((slot) => slot.date))];

    const [summaries, profile, kitchen, recent, waiting] = await Promise.all([
      Promise.all(dates.map((date) => this.days.getDay(userId, date, now))),
      Effect.runPromise(
        Effect.map(
          this.db.query.profile.findFirst({
            where: { userId },
            columns: { skippedMoments: true, timeZone: true },
          }),
          (row) => row ?? null,
        ),
      ),
      readKitchen(this.db, userId),
      recentTitles(this.db, userId, now),
      Effect.runPromise(
        this.db.query.shoppingItem.findMany({ where: { userId, checked: false }, columns: { name: true } }),
      ),
    ]);

    const timeZone = profile?.timeZone ?? 'Europe/Paris';
    const skipped = profile?.skippedMoments?.map((one) => one.toLowerCase() as MealType) ?? [];
    const slots = unique
      .map((slot) => ({
        ...slot,
        target: slotTarget(summaries[dates.indexOf(slot.date)], {
          ...slot,
          now,
          timeZone,
          skipped,
          planning: unique.filter((one) => one.date === slot.date).map((one) => one.mealType),
        }),
      }))
      .filter((slot) => slot.target.kcal >= MIN_KCAL);
    if (slots.length === 0) throw new UnprocessableEntityException('week_full');

    const quota = await this.quota.consumeCoach(userId, now);
    yield { type: 'started' };

    const run = this.agent.stream<unknown>({
      system: WEEK_SYSTEM_PROMPT,
      effort: 'low',
      text: buildWeekMessage({
        slots,
        recentTitles: recent,
        inspiration: kitchen.novelty ? inspiration() : null,
        kitchen,
      }),
      schema: answerJsonSchema(),
      spend: { userId, purpose: 'week' },
    });

    // Lines already waiting from before are not bought twice; the week's own
    // lines all go on, and the list adds up the quantities of a shared one.
    const known = new Set(waiting.map((item) => item.name.toLowerCase()));
    const done = new Set<number>();

    const save = async (meal: WeekMeal): Promise<PlannedMeal | null> => {
      const slot = slots[meal.slot];
      // A meal that does not fit is not a plan, whatever the model believes.
      if (slot === undefined || done.has(meal.slot)) return null;
      if (meal.totalKcal > Math.min(slot.target.remainingKcal, Math.round(slot.target.kcal * OVERSHOOT))) {
        return null;
      }
      done.add(meal.slot);

      const planned = await this.planned.plan(userId, {
        date: slot.date,
        mealType: slot.mealType,
        title: meal.title,
        totalKcal: meal.totalKcal,
        proteinG: meal.proteinG,
        carbG: meal.carbG,
        fatG: meal.fatG,
        fiberG: meal.fiberG,
        minutes: meal.minutes,
        ingredients: meal.ingredients,
        description: meal.why,
        steps: meal.steps,
      });
      const lines = meal.ingredients.filter(
        (line) => !known.has(line.name.toLowerCase()) && !inPantry(line.name, kitchen.pantry),
      );
      if (lines.length > 0) {
        await Effect.runPromise(
          Effect.map(
            this.db
              .insert(tables.shoppingItem)
              .values(
                lines.map((line) => ({
                  userId,
                  plannedMealId: planned.id,
                  name: line.name,
                  quantity: line.quantity,
                  alternative: line.alternative,
                })),
              )
              .returning(),
            (rows) => ({ count: rows.length }),
          ),
        );
      }
      return planned;
    };

    const parser = new IncrementalItemParser('meals');
    let step = await run.next();
    while (step.done !== true) {
      for (const found of parser.push(step.value)) {
        const meal = itemSchema.safeParse(found);
        const planned = meal.success ? await save(meal.data) : null;
        if (planned !== null) yield { type: 'meal', meal: planned };
      }
      step = await run.next();
    }

    if (done.size === 0) {
      const parsed = weekAnswerSchema.safeParse(step.value.parsed);
      if (!parsed.success) {
        this.logger.error('Model returned no parseable week');
        await this.quota.releaseCoach(userId, now);
        throw new Error('week_unparseable');
      }
      for (const meal of parsed.data.meals) {
        const planned = await save(meal);
        if (planned !== null) yield { type: 'meal', meal: planned };
      }
    }

    yield { type: 'done', quota };
  }
}
