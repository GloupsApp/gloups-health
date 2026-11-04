import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { estimationSchema, type Estimation, type Meal } from '@mioum/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { readCachedEstimation, writeCachedEstimation } from './cache';
import { AgentService } from '../ai/agent.service';
import { estimationJsonSchema } from './schema';
import { QuotaService, type QuotaState } from '../quota/quota.service';
import { ESTIMATION_SYSTEM_PROMPT, buildEstimationMessage } from './prompt';
import { personalContext, type PersonalContext } from './context';
import { CIQUAL_TOOL, ground } from './ciqual';
import { persistEstimation, type PersistResult } from './persist';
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

@Injectable()
export class AnalysisService {
  private readonly logger = new Logger(AnalysisService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly agent: AgentService,
    private readonly quota: QuotaService,
  ) {}

  async analyseText(input: AnalyseTextInput): Promise<AnalysisResult> {
    const context = await personalContext(this.prisma, input.userId, input.text);
    const cacheKey = hashInput(input.text, input.eatenAt.getUTCHours(), context);
    const cached = await readCachedEstimation(this.prisma, cacheKey);

    if (cached !== null) {
      const saved = await this.persistMeal(input, cached.estimation, cached.model);
      return { ...saved, quota: await this.quota.peek(input.userId), cached: true };
    }

    const quota = await this.quota.consume(input.userId);

    let estimated: { estimation: Estimation; model: string };
    try {
      estimated = await this.estimate(input, context);
    } catch (error) {
      await this.quota.release(input.userId);
      throw error;
    }

    const { estimation, model } = estimated;
    // A sentence with no food in it is not a meal at zero calories, and it
    // should not cost an analysis either.
    if (estimation.notFood) {
      await this.quota.release(input.userId);
      throw new BadRequestException('not_food');
    }
    // The model recorded is the one that actually answered, which is not always
    // the configured one once a fallback kicks in.
    await writeCachedEstimation(this.prisma, cacheKey, estimation, model);

    return { ...(await this.persistMeal(input, estimation, model)), quota, cached: false };
  }

  private async estimate(
    input: AnalyseTextInput,
    context: PersonalContext,
  ): Promise<{ estimation: Estimation; model: string }> {
    const { corrections, habits } = context;
    const message = buildEstimationMessage({
      text: input.text,
      eatenAtLabel: localMoment(input.eatenAt),
      recentCorrections: corrections,
      habits,
      portions: context.portions,
    });

    const answer = await this.agent.run<unknown>({
      system: ESTIMATION_SYSTEM_PROMPT,
      text: message,
      schema: estimationJsonSchema(),
      tools: [CIQUAL_TOOL],
      effort: 'low',
      spend: { userId: input.userId, purpose: 'text' },
    });

    const parsed = estimationSchema.safeParse(answer.parsed);
    if (!parsed.success) {
      this.logger.error('Model returned no parseable estimation');
      throw new Error('estimation_unparseable');
    }

    return { estimation: ground(parsed.data), model: answer.model };
  }

  private persistMeal(
    input: AnalyseTextInput,
    estimation: Estimation,
    model: string | null,
  ): Promise<PersistResult> {
    return persistEstimation(this.prisma, {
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
