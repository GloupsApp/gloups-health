import { AiAnswerError } from '../ai/errors';
import { Effect } from 'effect';
import { Logger } from '../logger';
import { mealIdeaSchema, mealIdeasSchema, type MealIdea, type MealType } from '@mioum/contracts';
import { z } from 'zod';
import type { Agent } from '../ai/agent.service';
import { IncrementalItemParser } from '../analysis/item-stream';
import { DaysService } from '../days/days.service';
import type { Database } from '../db/database';
import { QuotaService, type QuotaState } from '../quota/quota.service';
import { readKitchen } from '../profile/kitchen';
import { buildIdeasMessage, IDEAS_SYSTEM_PROMPT } from './ideas.prompt';
import { slotTarget } from './slot-target';
import { inspiration, recentTitles } from '../ai/variety';

/** Below this, no meal is worth proposing: the day is already full. */
const MIN_KCAL = 150;
/** How far past its part an idea may go before it eats into the dessert. */
const OVERSHOOT = 1.1;

let cachedSchema: Record<string, unknown> | null = null;

function ideasJsonSchema(): Record<string, unknown> {
  if (cachedSchema === null) {
    const { $schema, ...rest } = z.toJSONSchema(mealIdeasSchema, { io: 'input' }) as Record<string, unknown>;
    void $schema;
    cachedSchema = rest;
  }
  return cachedSchema;
}

export class IdeasService {
  private readonly logger = new Logger(IdeasService.name);

  constructor(
    private readonly agent: Agent,
    private readonly days: DaysService,
    private readonly db: Database,
    private readonly quota: QuotaService,
  ) {}

  /**
   * Three meals sized for one meal of that day, in this person's taste,
   * yielded one by one as the model writes them: the first idea lands in a
   * few seconds rather than the three in a minute. The figures are a promise
   * rather than a measure, and the plate is still weighed if photographed.
   */
  stream(
    userId: string,
    mealType: MealType,
    date: string,
    emit: (
      event: { type: 'idea'; idea: MealIdea } | { type: 'done'; quota: QuotaState } | { type: 'full' },
    ) => Effect.Effect<void>,
    at?: Date,
  ) {
    return Effect.gen({ self: this }, function* () {
      const now = at ?? new Date();
      const [summary, profile] = yield* Effect.all(
        [
          this.days.getDay(userId, date, now),
          this.db.query.profile.findFirst({
            where: { userId },
            columns: { skippedMoments: true, timeZone: true },
          }),
        ],
        { concurrency: 'unbounded' },
      );
      const target = slotTarget(summary, {
        date,
        mealType,
        now,
        timeZone: profile?.timeZone ?? 'Europe/Paris',
        skipped: profile?.skippedMoments?.map((one) => one.toLowerCase() as MealType) ?? [],
      });
      if (target.kcal < MIN_KCAL) {
        yield* emit({ type: 'full' });
        return;
      }
      const ceilingKcal = Math.min(target.remainingKcal, Math.round(target.kcal * OVERSHOOT));

      const quota = yield* this.quota.consumeCoach(userId, now);

      const [recent, kitchen] = yield* Effect.all(
        [recentTitles(this.db, userId, now), readKitchen(this.db, userId)],
        { concurrency: 'unbounded' },
      );

      const parser = new IncrementalItemParser('ideas');
      let sent = 0;
      const answer = yield* this.agent.stream<unknown>(
        {
          system: IDEAS_SYSTEM_PROMPT,
          effort: 'low',
          text: buildIdeasMessage({
            date,
            mealType,
            remainingKcal: target.remainingKcal,
            mealKcal: target.kcal,
            meal: target,
            recentTitles: recent,
            inspiration: kitchen.novelty ? inspiration() : null,
            kitchen,
          }),
          schema: ideasJsonSchema(),
          spend: { userId, purpose: 'ideas' },
        },
        (delta) =>
          Effect.gen(function* () {
            for (const found of parser.push(delta)) {
              const idea = mealIdeaSchema.safeParse(found);
              // A meal that does not fit is not an idea, whatever the model believes.
              if (idea.success && idea.data.totalKcal <= ceilingKcal && sent < 3) {
                sent += 1;
                yield* emit({ type: 'idea', idea: idea.data });
              }
            }
          }),
      );

      if (sent === 0) {
        const parsed = mealIdeasSchema.safeParse(answer.parsed);
        if (!parsed.success) {
          yield* this.logger.error('Model returned no parseable ideas');
          if (quota.limit !== null) yield* this.quota.releaseCoach(userId, now);
          return yield* new AiAnswerError({ workflow: 'ideas' });
        }
        for (const idea of parsed.data.ideas.filter((one) => one.totalKcal <= ceilingKcal)) {
          yield* emit({ type: 'idea', idea });
        }
      }

      yield* emit({ type: 'done', quota });
    });
  }
}
