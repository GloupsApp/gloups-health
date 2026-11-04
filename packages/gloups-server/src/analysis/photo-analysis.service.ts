import { Effect, Result } from 'effect';
import { Logger } from '../logger';
import { createHash } from 'node:crypto';
import type { Estimation, EstimationItem, Meal } from '@mioum/contracts';
import type { Database } from '../db/database';
import { readCachedEstimation, writeCachedEstimation } from './cache';
import type { Agent } from '../ai/agent.service';
import {
  UnparseableEstimation,
  photoEstimationItemSchema,
  photoEstimationJsonSchema,
  photoEstimationSchema,
} from './schema';
import { HouseFullException, QuotaService, type QuotaState } from '../quota/quota.service';
import { PHOTO_SYSTEM_PROMPT, buildPhotoMessage } from './photo-prompt';
import { IncrementalItemParser } from './item-stream';
import { alreadyLogged, persistEstimation } from './persist';
import { personalContext, type PersonalContext } from './context';
import { CIQUAL_TOOL, ground, groundItem } from './ciqual';
import { PhotoStorageService } from './photo-storage.service';
import { localMoment } from './clock';

interface AnalysisItem {
  type: 'item';
  item: EstimationItem;
}

type AnalysisResult =
  | { type: 'done'; meal: Meal; quota: QuotaState; cached: boolean }
  | { type: 'error'; code: 'quota_exhausted' | 'unavailable' | 'analysis_failed' | 'no_food' };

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

export class PhotoAnalysisService {
  private readonly logger = new Logger(PhotoAnalysisService.name);

  constructor(
    private readonly db: Database,
    private readonly agent: Agent,
    private readonly quota: QuotaService,
    private readonly photos: PhotoStorageService,
  ) {}

  analyse = Effect.fn('PhotoAnalysisService.analyse')(
    { self: this },
    function* (
      this: PhotoAnalysisService,
      input: AnalysePhotoInput,
      emit: (event: AnalysisItem) => Effect.Effect<void>,
    ) {
      // A phone whose answer was lost sends the same photo again, and the model
      // was already paid to read it. The name of the send survives a lost answer.
      const logged = yield* alreadyLogged(this.db, input.userId, input.requestId);
      if (logged !== null) {
        const quota = yield* this.quota.peek(input.userId);
        return { type: 'done', meal: logged, quota, cached: true } satisfies AnalysisResult;
      }

      const hash = createHash('sha256')
        .update(input.image)
        .update(
          JSON.stringify([
            input.note ?? '',
            input.depth?.distanceCm ?? null,
            input.depth?.frameWidthCm ?? null,
          ]),
        )
        .digest('hex');
      // Read alongside the cache: a new photo, which is nearly every photo, misses it.
      const [cached, context] = yield* Effect.all(
        [readCachedEstimation(this.db, hash), personalContext(this.db, input.userId)],
        { concurrency: 'unbounded' },
      );

      if (cached !== null && !cached.estimation.notFood) {
        for (const item of cached.estimation.items) {
          yield* emit({ type: 'item', item });
        }
        const saved = yield* this.persist(input, cached.estimation, cached.model);
        const quota = yield* this.quota.peek(input.userId);
        return { type: 'done', ...saved, quota, cached: true } satisfies AnalysisResult;
      }

      const reservedAt = new Date();
      const reservation = yield* Effect.result(this.quota.consume(input.userId, reservedAt));
      if (Result.isFailure(reservation)) {
        // The day's ceiling for everyone reads as a busy server.
        return {
          type: 'error',
          code: reservation.failure instanceof HouseFullException ? 'unavailable' : 'quota_exhausted',
        } satisfies AnalysisResult;
      }

      const quota = reservation.success;
      const release = quota.limit === null ? Effect.void : this.quota.release(input.userId, reservedAt);
      const answer = yield* this.streamEstimation(input, context, emit).pipe(
        Effect.onError(() => release.pipe(Effect.orDie)),
        Effect.result,
      );
      if (Result.isFailure(answer)) {
        yield* this.logger.error(`Photo analysis failed: ${String(answer.failure)}`);
        return { type: 'error', code: 'analysis_failed' } satisfies AnalysisResult;
      }

      const { estimation, model } = answer.success;
      if (estimation.notFood) {
        yield* release;
        return { type: 'error', code: 'no_food' } satisfies AnalysisResult;
      }

      const [, saved] = yield* Effect.all(
        [
          writeCachedEstimation(this.db, hash, estimation, model),
          this.persist(input, estimation, model),
        ],
        { concurrency: 'unbounded' },
      );
      return {
        type: 'done',
        ...saved,
        quota,
        cached: false,
      } satisfies AnalysisResult;
    },
  );

  /**
   * Yields each food the moment the model finishes writing it, so the waiting
   * screen fills in as the answer arrives. The partial items are for display
   * only: the meal that gets stored comes from the final parse.
   */
  private streamEstimation = Effect.fn('PhotoAnalysisService.streamEstimation')(
    { self: this },
    function* (
      this: PhotoAnalysisService,
      input: AnalysePhotoInput,
      context: PersonalContext,
      emit: (event: AnalysisItem) => Effect.Effect<void>,
    ) {
      const parser = new IncrementalItemParser();
      if (input.depth !== undefined) {
        yield* this.logger.log(
          `depth: ${input.depth.distanceCm.toFixed(1)} cm away, frame ${input.depth.frameWidthCm.toFixed(1)} cm wide`,
        );
      }

      const answer = yield* this.agent.stream<unknown, never, never>(
        {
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
        },
        (delta) =>
          Effect.gen(function* () {
            for (const candidate of parser.push(delta)) {
              const parsed = photoEstimationItemSchema.safeParse(candidate);
              if (parsed.success) yield* emit({ type: 'item', item: groundItem(parsed.data) });
            }
          }),
      );

      const estimation = photoEstimationSchema.safeParse(answer.parsed);
      if (!estimation.success)
        return yield* new UnparseableEstimation({ message: 'estimation_unparseable' });
      return { estimation: ground(estimation.data), model: answer.model };
    },
  );

  private persist = Effect.fn('PhotoAnalysisService.persist')(
    { self: this },
    function* (
      this: PhotoAnalysisService,
      input: AnalysePhotoInput,
      estimation: Estimation,
      model: string,
    ) {
      const photoKey = yield* this.photos.save(input.userId, input.image);
      const removePhoto = this.photos.remove(photoKey);
      const saved = yield* persistEstimation(this.db, {
        model,
        userId: input.userId,
        eatenAt: input.eatenAt,
        source: 'PHOTO',
        photoKey,
        estimation,
        requestId: input.requestId,
      }).pipe(Effect.tapError(() => removePhoto));
      if (!saved.photoStored) {
        yield* removePhoto;
      }
      return { meal: saved.meal };
    },
    Effect.uninterruptible,
  );
}
