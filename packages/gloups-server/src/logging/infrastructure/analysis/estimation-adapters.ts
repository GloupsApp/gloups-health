import { estimationSchema, safeParse } from '@gloups/contracts';
import { Bytes, Effect, Layer } from 'effect';
import { Digest } from 'effect/crypto';
import { Agent } from '../../../ai/agent';
import { Database } from '../../../db/database';
import type { Language } from '../../../shared/domain/language';
import type { UserId } from '../../../shared/domain/user-id';
import {
  EstimatedMeals,
  EstimationCache,
  EstimationWriter,
  PersonalContexts,
  type EstimateRecord,
  type PersonalContext,
  type PhotoRequest,
  type TextRequest,
} from '../../application/estimations';
import { asUpstream } from '../../../shared/domain/refusals';
import { MealUpstream } from '../../domain/errors';
import { readCachedEstimation, writeCachedEstimation } from './cache';
import { ciqualTool, ground, groundItem } from './ciqual';
import { localMoment } from './clock';
import { personalContext } from './context';
import { IncrementalItemParser } from './item-stream';
import { persistEstimation } from './persist';
import { PHOTO_SYSTEM_PROMPT, buildPhotoMessage } from './photo-prompt';
import { PhotoStorage } from '../../application/photo-storage';
import { ESTIMATION_SYSTEM_PROMPT, buildEstimationMessage } from './prompt';
import {
  UnparseableEstimation,
  estimationJsonSchema,
  photoEstimationItemSchema,
  photoEstimationJsonSchema,
  photoEstimationSchema,
} from './schema';

const utf8 = new TextEncoder();

function upstream(cause: Error) {
  return new MealUpstream({ cause: asUpstream(cause) });
}

/**
 * Keyed on what the model was actually asked, context included. Two people
 * whose prompts carry nothing personal ask the same question and share one
 * answer: that halves the calls and stops the same plate coming back at 635
 * for one of them and 735 for the other. As soon as habits or corrections
 * enter the prompt, the key parts and each gets their own.
 *
 * The hour is part of it because the same words at breakfast and at dinner
 * are not the same portion. The language is too, because the foods come back
 * named in it; French keeps the keys it had before there was a choice.
 */
function textKeyInput(text: string, hour: number, context: PersonalContext, language: Language): Uint8Array {
  const normalised = text.trim().toLowerCase().replace(/\s+/g, ' ');
  // Everything personal that reaches the prompt reaches the key, or two people
  // with different kitchens would share one answer.
  const personal = `${context.habits}|${context.portions}|${context.corrections.join('|')}`;
  const spoken = language === 'fr' ? '' : `|${language}`;
  return utf8.encode(`${normalised}|${hour}|${personal}${spoken}`);
}

function photoKeyInput(request: PhotoRequest): Uint8Array {
  const asked = [request.note ?? '', request.depth?.distanceCm ?? null, request.depth?.frameWidthCm ?? null];
  if (request.language !== 'fr') asked.push(request.language);
  return Bytes.concat([request.image, utf8.encode(JSON.stringify(asked))]);
}

export const estimationCacheLayer = Layer.effect(
  EstimationCache,
  Effect.gen(function* () {
    const db = yield* Database;
    const digest = yield* Digest.Digest;
    return EstimationCache.of({
      textKey: (text, hour, context, language) =>
        digest.digestHex(Digest.sha256, textKeyInput(text, hour, context, language)),
      photoKey: (request) => digest.digestHex(Digest.sha256, photoKeyInput(request)),
      read: (key) => readCachedEstimation(db, key).pipe(Effect.orDie),
      write: (key, record) =>
        writeCachedEstimation(db, key, record.estimation, record.model).pipe(Effect.orDie),
    });
  }),
);

export const personalContextsLayer = Layer.effect(
  PersonalContexts,
  Effect.gen(function* () {
    const db = yield* Database;
    return PersonalContexts.of({
      read: (userId: UserId, text?: string) => personalContext(db, userId, text).pipe(Effect.orDie),
    });
  }),
);

export const estimationWriterLayer = Layer.unwrap(
  Effect.gen(function* () {
    const agent = yield* Agent;
    const text = (request: TextRequest, context: PersonalContext) =>
      Effect.gen(function* () {
        const ask = agent.run<unknown>({
          system: ESTIMATION_SYSTEM_PROMPT,
          text: buildEstimationMessage({
            text: request.text,
            eatenAtLabel: localMoment(request.eatenAt, context.timeZone),
            recentCorrections: context.corrections,
            habits: context.habits,
            portions: context.portions,
          }),
          schema: estimationJsonSchema(),
          tools: [ciqualTool(request.language)],
          effort: 'low',
          spend: { userId: request.userId, purpose: 'text' },
          language: request.language,
        });

        let answer = yield* ask;
        let parsed = safeParse(estimationSchema, answer.parsed);
        // One more try before the person sees an error: an answer can be valid
        // JSON in the wrong shape, and the next one almost never is.
        if (!parsed.success) {
          answer = yield* ask;
          parsed = safeParse(estimationSchema, answer.parsed);
        }
        if (!parsed.success) {
          yield* Effect.logError('Model returned no parseable estimation');
          return yield* new UnparseableEstimation({ message: 'estimation_unparseable' });
        }
        return { estimation: ground(parsed.data), model: answer.model };
      }).pipe(Effect.mapError(upstream));

    const photo = (
      request: PhotoRequest,
      context: PersonalContext,
      onItem: Parameters<EstimationWriter['Service']['photo']>[2],
    ) =>
      Effect.gen(function* () {
        const parser = new IncrementalItemParser();
        if (request.depth !== undefined) {
          yield* Effect.logInfo(
            `depth: ${request.depth.distanceCm.toFixed(1)} cm away, frame ${request.depth.frameWidthCm.toFixed(1)} cm wide`,
          );
        }

        const answer = yield* agent.stream<unknown, never, never>(
          {
            system: PHOTO_SYSTEM_PROMPT,
            text: buildPhotoMessage({
              eatenAtLabel: localMoment(request.eatenAt, context.timeZone),
              note: request.note,
              depth: request.depth,
              recentCorrections: context.corrections,
              habits: context.habits,
              portions: context.portions,
            }),
            image: { base64: request.image.toString('base64'), mediaType: request.mediaType },
            schema: photoEstimationJsonSchema(),
            tools: [ciqualTool(request.language)],
            effort: 'medium',
            spend: { userId: request.userId, purpose: 'photo' },
            language: request.language,
          },
          (delta) =>
            Effect.gen(function* () {
              for (const candidate of parser.push(delta)) {
                const parsed = safeParse(photoEstimationItemSchema, candidate);
                if (parsed.success) yield* onItem(groundItem(parsed.data));
              }
            }),
        );

        const estimation = safeParse(photoEstimationSchema, answer.parsed);
        if (!estimation.success) {
          return yield* new UnparseableEstimation({ message: 'estimation_unparseable' });
        }
        return { estimation: ground(estimation.data), model: answer.model };
      }).pipe(Effect.mapError(upstream));

    return Layer.succeed(EstimationWriter, EstimationWriter.of({ text, photo }));
  }),
);

export const estimatedMealsLayer = Layer.effect(
  EstimatedMeals,
  Effect.gen(function* () {
    const photos = yield* PhotoStorage;
    const db = yield* Database;

    const saveText = (request: TextRequest, record: EstimateRecord) =>
      persistEstimation(db, {
        model: record.model,
        userId: request.userId,
        eatenAt: request.eatenAt,
        source: request.source === 'voice' ? 'voice' : 'text',
        estimation: record.estimation,
        requestId: request.requestId,
      }).pipe(
        Effect.map(({ meal }) => meal),
        Effect.orDie,
      );

    /** The picture goes if the meal does not land: the failure is seen here, before it is a defect. */
    const savePhoto = (request: PhotoRequest, record: EstimateRecord) =>
      Effect.gen(function* () {
        const key = yield* photos.save(request.userId, request.image);
        const removePhoto = photos.remove(key);
        const saved = yield* persistEstimation(db, {
          model: record.model,
          userId: request.userId,
          eatenAt: request.eatenAt,
          source: 'photo',
          photoKey: key,
          estimation: record.estimation,
          requestId: request.requestId,
        }).pipe(Effect.tapError(() => removePhoto));
        if (!saved.photoStored) yield* removePhoto;
        return saved.meal;
      }).pipe(Effect.uninterruptible, Effect.orDie);

    return EstimatedMeals.of({ saveText, savePhoto });
  }),
);
