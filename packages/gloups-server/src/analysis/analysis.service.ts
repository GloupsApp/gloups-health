import { Effect } from 'effect';
import { BadRequestException } from '../http/errors';
import { Logger } from '../logger';
import { createHash } from 'node:crypto';
import { estimationSchema, type Estimation, type Meal } from '@mioum/contracts';
import type { Database } from '../db/database';
import { readCachedEstimation, writeCachedEstimation } from './cache';
import type { Agent } from '../ai/agent.service';
import { UnparseableEstimation, estimationJsonSchema } from './schema';
import { QuotaService, type QuotaState } from '../quota/quota.service';
import { ESTIMATION_SYSTEM_PROMPT, buildEstimationMessage } from './prompt';
import { personalContext, type PersonalContext } from './context';
import { CIQUAL_TOOL, ground } from './ciqual';
import { persistEstimation } from './persist';
import { localMoment } from './clock';

export interface AnalyseTextInput {
  userId: string;
  text: string;
  eatenAt: Date;
  source: 'text' | 'voice';
  /** What the phone called this send, so replaying it returns the same meal. */
  requestId?: string;
}

export interface AnalysisResult {
  meal: Meal;
  quota: QuotaState;
  cached: boolean;
  /** Set when the lines joined a meal already open, so it can be undone. */
}

export class AnalysisService {
  private readonly logger = new Logger(AnalysisService.name);

  constructor(
    private readonly db: Database,
    private readonly agent: Agent,
    private readonly quota: QuotaService,
  ) {}

  analyseText = Effect.fn('AnalysisService.analyseText')(
    { self: this },
    function* (this: AnalysisService, input: AnalyseTextInput) {
      const context = yield* personalContext(this.db, input.userId, input.text);
      const cacheKey = hashInput(input.text, input.eatenAt.getUTCHours(), context);
      const cached = yield* readCachedEstimation(this.db, cacheKey);

      if (cached !== null) {
        const saved = yield* this.persistMeal(input, cached.estimation, cached.model);
        return { meal: saved.meal, quota: yield* this.quota.peek(input.userId), cached: true };
      }

      const reservedAt = new Date();
      const quota = yield* this.quota.consume(input.userId, reservedAt);

      const { estimation, model } = yield* this.estimate(input, context).pipe(
        Effect.onError(() =>
          quota.limit === null
            ? Effect.void
            : this.quota.release(input.userId, reservedAt).pipe(Effect.orDie),
        ),
      );
      // A sentence with no food in it is not a meal at zero calories, and it
      // should not cost an analysis either.
      if (estimation.notFood) {
        if (quota.limit !== null) yield* this.quota.release(input.userId, reservedAt);
        return yield* Effect.fail(new BadRequestException('not_food'));
      }
      // The model recorded is the one that actually answered, which is not always
      // the configured one once a fallback kicks in.
      yield* writeCachedEstimation(this.db, cacheKey, estimation, model);

      const saved = yield* this.persistMeal(input, estimation, model);
      return { meal: saved.meal, quota, cached: false };
    },
  );

  private estimate = Effect.fn('AnalysisService.estimate')(
    { self: this },
    function* (this: AnalysisService, input: AnalyseTextInput, context: PersonalContext) {
      const { corrections, habits } = context;
      const message = buildEstimationMessage({
        text: input.text,
        eatenAtLabel: localMoment(input.eatenAt),
        recentCorrections: corrections,
        habits,
        portions: context.portions,
      });

      const answer = yield* this.agent.run<unknown>({
        system: ESTIMATION_SYSTEM_PROMPT,
        text: message,
        schema: estimationJsonSchema(),
        tools: [CIQUAL_TOOL],
        effort: 'low',
        spend: { userId: input.userId, purpose: 'text' },
      });

      const parsed = estimationSchema.safeParse(answer.parsed);
      if (!parsed.success) {
        yield* this.logger.error('Model returned no parseable estimation');
        return yield* new UnparseableEstimation({ message: 'estimation_unparseable' });
      }

      return { estimation: ground(parsed.data), model: answer.model };
    },
  );

  private persistMeal(input: AnalyseTextInput, estimation: Estimation, model: string | null) {
    return persistEstimation(this.db, {
      model,
      userId: input.userId,
      eatenAt: input.eatenAt,
      source: input.source === 'voice' ? 'VOICE' : 'TEXT',
      estimation,
      requestId: input.requestId,
    });
  }
}

/**
 * Keyed on what the model was actually asked, context included. Two people
 * whose prompts carry nothing personal ask the same question and share one
 * answer: that halves the calls and stops the same plate coming back at 635
 * for one of them and 735 for the other. As soon as habits or corrections
 * enter the prompt, the key parts and each gets their own.
 *
 * The hour is part of it because the same words at breakfast and at dinner
 * are not the same portion.
 */
function hashInput(text: string, hour: number, context: PersonalContext): string {
  const normalised = text.trim().toLowerCase().replace(/\s+/g, ' ');
  // Everything personal that reaches the prompt reaches the key, or two people
  // with different kitchens would share one answer.
  const personal = `${context.habits}|${context.portions}|${context.corrections.join('|')}`;
  return createHash('sha256').update(`${normalised}|${hour}|${personal}`).digest('hex');
}
