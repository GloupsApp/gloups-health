import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  type Estimation,
  type EstimationItem,
  type Meal,
} from '@mioum/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { readCachedEstimation, writeCachedEstimation } from './cache';
import { AgentService, type AgentAnswer } from '../ai/agent.service';
import { photoEstimationItemSchema, photoEstimationJsonSchema, photoEstimationSchema } from './schema';
import { HouseFullException, QuotaService, type QuotaState } from '../quota/quota.service';
import { PHOTO_SYSTEM_PROMPT, buildPhotoMessage } from './photo-prompt';
import { IncrementalItemParser } from './item-stream';
import { alreadyLogged, persistEstimation, type PersistResult } from './persist';
import { personalContext } from './context';
import { CIQUAL_TOOL, ground, groundItem } from './ciqual';
import { PhotoStorageService } from './photo-storage.service';
import { localMoment } from './clock';

export type AnalysisEvent =
  | { type: 'item'; item: EstimationItem }
  | {
      type: 'done';
      meal: Meal;
      quota: QuotaState;
      cached: boolean;
    }
  | { type: 'error'; code: string };

export interface AnalysePhotoInput {
  userId: string;
  image: Buffer;
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp';
  eatenAt: Date;
  note?: string;
  /** What the depth sensor measured at the plate, when the phone has one. */
  depth?: { distanceCm: number; frameWidthCm: number };
  /** What the phone called this send, so replaying it returns the same meal. */
  requestId?: string;
}

const MAX_OUTPUT_TOKENS = 2000;

@Injectable()
export class PhotoAnalysisService {
  private readonly logger = new Logger(PhotoAnalysisService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly agent: AgentService,
    private readonly quota: QuotaService,
    private readonly photos: PhotoStorageService,
  ) {}

  async *analyse(input: AnalysePhotoInput): AsyncGenerator<AnalysisEvent> {
    // A phone whose answer was lost sends the same photo again, and the model
    // was already paid to read it. The estimation cache is only written once
    // an answer lands, so replays that left before it did find nothing there:
    // the name of the send is what stops one lost answer costing six.
    const logged = await alreadyLogged(this.prisma, input.userId, input.requestId);
    if (logged !== null) {
      yield { type: 'done', meal: logged, quota: await this.quota.peek(input.userId), cached: true };
      return;
    }

    const hash = createHash('sha256')
      .update(input.image)
      .update(JSON.stringify([input.note ?? '', input.depth?.distanceCm ?? null, input.depth?.frameWidthCm ?? null]))
      .digest('hex');
    // Read alongside the cache: a new photo, which is nearly every photo, misses it.
    const [cached, context] = await Promise.all([
      readCachedEstimation(this.prisma, hash),
      personalContext(this.prisma, input.userId),
    ]);

    if (cached !== null && !cached.estimation.notFood) {
      for (const item of cached.estimation.items) {
        yield { type: 'item', item };
      }
      const saved = await this.persist(input, cached.estimation, cached.model);
      yield {
        type: 'done',
        ...saved,
        quota: await this.quota.peek(input.userId),
        cached: true,
      };
      return;
    }

    let answered = 'unknown';
    let quota: QuotaState;
    try {
      quota = await this.quota.consume(input.userId);
    } catch (error) {
      // The day's ceiling for everyone is not the same news as a spent
      // personal quota: nobody can buy their way past it, so it reads as the
      // server being busy rather than as an offer.
      yield {
        type: 'error',
        code: error instanceof HouseFullException ? 'unavailable' : 'quota_exhausted',
      };
      return;
    }

    let estimation: Estimation;
    try {
      estimation = yield* this.streamEstimation(input, context, (model) => {
        answered = model;
      });
    } catch (error) {
      await this.quota.release(input.userId);
      this.logger.error(`Photo analysis failed: ${String(error)}`);
      yield { type: 'error', code: 'analysis_failed' };
      return;
    }

    // A table with no food on it is not a meal at zero calories, and it should
    // not cost an analysis either: the screen already promises as much.
    if (estimation.notFood) {
      await this.quota.release(input.userId);
      yield { type: 'error', code: 'no_food' };
      return;
    }

    const [, saved] = await Promise.all([
      writeCachedEstimation(this.prisma, hash, estimation, answered),
      this.persist(input, estimation, answered),
    ]);

    yield { type: 'done', ...saved, quota, cached: false };
  }

  /**
   * Yields each food the moment the model finishes writing it, so the waiting
   * screen fills in as the answer arrives. The partial items are for display
   * only: the meal that gets stored comes from the final parse.
   */
  private async *streamEstimation(
    input: AnalysePhotoInput,
    context: Awaited<ReturnType<typeof personalContext>>,
    onModel: (model: string) => void,
  ): AsyncGenerator<AnalysisEvent, Estimation> {
    const parser = new IncrementalItemParser();
    if (input.depth !== undefined) {
      this.logger.log(
        `depth: ${input.depth.distanceCm.toFixed(1)} cm away, frame ${input.depth.frameWidthCm.toFixed(1)} cm wide`,
      );
    }

    const answer = yield* pipe(
      this.agent.stream<unknown>({
        system: PHOTO_SYSTEM_PROMPT,
        text: buildPhotoMessage({
          eatenAtLabel: localMoment(input.eatenAt),
          note: input.note,
          depth: input.depth,
          recentCorrections: context.corrections,
          habits: context.habits,
          portions: context.portions,
        }),
        image: { base64: input.image.toString('base64'), mediaType: input.mediaType },
        schema: photoEstimationJsonSchema(),
        tools: [CIQUAL_TOOL],
        effort: 'medium',
        spend: { userId: input.userId, purpose: 'photo' },
      }),
      function* (delta) {
        for (const candidate of parser.push(delta)) {
          const parsed = photoEstimationItemSchema.safeParse(candidate);
          if (parsed.success) yield { type: 'item' as const, item: groundItem(parsed.data) };
        }
      },
    );

    onModel(answer.model);

    const estimation = photoEstimationSchema.safeParse(answer.parsed);
    if (!estimation.success) throw new Error('estimation_unparseable');
    return ground(estimation.data);
  }

  private async persist(
    input: AnalysePhotoInput,
    estimation: Estimation,
    model: string | null,
  ): Promise<PersistResult> {
    const photoKey = await this.photos.save(input.userId, input.image);
    return persistEstimation(this.prisma, {
      model,
      userId: input.userId,
      eatenAt: input.eatenAt,
      source: 'PHOTO',
      photoKey,
      estimation,
      requestId: input.requestId,
    });
  }
}

/**
 * Reads a stream of deltas, turning each into whatever the caller wants to
 * emit, and hands back what the stream returned once it is done.
 */
async function* pipe<Out, Ret>(
  source: AsyncGenerator<string, Ret>,
  each: (delta: string) => Generator<Out>,
): AsyncGenerator<Out, Ret> {
  let step = await source.next();
  while (step.done !== true) {
    yield* each(step.value);
    step = await source.next();
  }
  return step.value;
}
